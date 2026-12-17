import { Inject, Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { SUBSCRIPTION_CANCELLATION_REPOSITORY } from './subscription-cancellation.constants.js';
import type { ISubscriptionCancellationRepository, SubscriptionCancellationData } from './subscription-cancellation-repository.interface.js';

@Injectable()
export class SubscriptionCancellationService {
  private readonly logger = new Logger(SubscriptionCancellationService.name);
  constructor(
    @Inject(SUBSCRIPTION_CANCELLATION_REPOSITORY) private readonly repository: ISubscriptionCancellationRepository,
    private readonly stripeService: StripeService,
    private readonly retryService: WebhookRetryService,
  ) {}

  async processPendingEvents(limit = 20): Promise<{ total: number; processed: number; ignored: number; skipped: number; failed: number }> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid cancellation batch size');
    const events = await this.repository.findPendingEvents(limit);
    const result = { total: events.length, processed: 0, ignored: 0, skipped: 0, failed: 0 };
    for (const event of events) {
      try {
        const data = await this.verify(event.payload);
        if (!data) {
          const ignored = await this.repository.ignoreEvent(event.id, event.attemptCount);
          if (ignored) result.ignored++;
          else result.skipped++;
          continue;
        }
        const processed = await this.repository.processCancellation(event.id, data, event.attemptCount);
        if (processed) result.processed++;
        else result.skipped++;
      } catch {
        this.logger.error(`Failed to cancel subscription event: ${event.providerEventId}`);
        const recorded = await this.retryService.recordFailure({ id: event.id, attemptCount: event.attemptCount });
        if (recorded) result.failed++;
        else result.skipped++;
      }
    }
    return result;
  }

  private asObject(value: unknown): Record<string, unknown> | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  }

  private getStripeId(value: unknown): string | null {
    if (typeof value === 'string') return value;
    const object = this.asObject(value);
    return typeof object?.id === 'string' ? object.id : null;
  }

  private isTerminalStatus(status: unknown): boolean {
    return status === 'canceled' || status === 'incomplete_expired';
  }

  private async verify(payload: unknown): Promise<SubscriptionCancellationData | null> {
    const event = this.asObject(payload);
    const subscription = this.asObject(this.asObject(event?.data)?.object);
    const subscriptionId = subscription?.id;
    if (event?.livemode !== false || event.type !== 'customer.subscription.deleted' ||
        subscription?.object !== 'subscription' || typeof subscriptionId !== 'string' ||
        !subscriptionId.startsWith('sub_') || !this.isTerminalStatus(subscription.status)) {
      throw new Error('Invalid subscription cancellation payload');
    }
    const metadata = this.asObject(subscription.metadata);
    const workspaceId = metadata?.workspaceId;
    const planId = metadata?.planId;
    if (workspaceId === undefined && planId === undefined) {
      if (await this.repository.hasLocalSubscription(subscriptionId)) throw new Error('Known subscription is missing metadata');
      return null;
    }
    if (typeof workspaceId !== 'string' || !isUUID(workspaceId) || typeof planId !== 'string' || !isUUID(planId)) throw new Error('Invalid cancellation metadata');
    const stripeCustomerId = this.getStripeId(subscription.customer);
    if (!stripeCustomerId?.startsWith('cus_')) throw new Error('Missing Stripe customer');
    const remote = this.asObject(await this.stripeService.retrieveSubscription(subscriptionId));
    if (!remote || remote.id !== subscriptionId || remote.object !== 'subscription' || remote.livemode !== false || !this.isTerminalStatus(remote.status)) {
      throw new Error('Stripe subscription has not ended');
    }
    const remoteMetadata = this.asObject(remote.metadata);
    if (this.getStripeId(remote.customer) !== stripeCustomerId || remoteMetadata?.workspaceId !== workspaceId || remoteMetadata?.planId !== planId) {
      throw new Error('Stripe cancellation ownership mismatch');
    }
    return { workspaceId, planId, stripeCustomerId, stripeSubscriptionId: subscriptionId };
  }
}
