import { Inject, Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { SUBSCRIPTION_UPDATED_REPOSITORY } from './subscription-updated.constants.js';
import type { ISubscriptionUpdatedRepository, SubscriptionUpdatedData } from './subscription-updated-repository.interface.js';

@Injectable()
export class SubscriptionUpdatedService {
  private readonly logger = new Logger(SubscriptionUpdatedService.name);
  constructor(
    @Inject(SUBSCRIPTION_UPDATED_REPOSITORY) private readonly repository: ISubscriptionUpdatedRepository,
    private readonly stripeService: StripeService,
    private readonly retryService: WebhookRetryService,
  ) {}

  async processPendingEvents(limit = 20): Promise<{ total: number; processed: number; ignored: number; skipped: number; failed: number }> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid subscription batch size');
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
        const processed = await this.repository.processUpdate(event.id, data, event.attemptCount);
        if (processed) result.processed++;
        else result.skipped++;
      } catch {
        this.logger.error(`Failed to synchronize subscription event: ${event.providerEventId}`);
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

  private async verify(payload: unknown): Promise<SubscriptionUpdatedData | null> {
    const event = this.asObject(payload);
    const subscriptionId = this.asObject(this.asObject(event?.data)?.object)?.id;
    if (event?.livemode !== false || event.type !== 'customer.subscription.updated' ||
        typeof subscriptionId !== 'string' || !subscriptionId.startsWith('sub_')) {
      throw new Error('Invalid subscription update payload');
    }
    const local = await this.repository.findLocalSubscription(subscriptionId);
    const remote = this.asObject(await this.stripeService.retrieveSubscription(subscriptionId));
    if (!remote || remote.id !== subscriptionId || remote.object !== 'subscription' || remote.livemode !== false) {
      throw new Error('Invalid Stripe subscription');
    }
    const metadata = this.asObject(remote.metadata);
    const workspaceId = metadata?.workspaceId;
    const planId = metadata?.planId;
    if (!local && workspaceId === undefined && planId === undefined) return null;
    if (typeof workspaceId !== 'string' || !isUUID(workspaceId) || typeof planId !== 'string' || !isUUID(planId)) {
      throw new Error('Invalid subscription metadata');
    }
    if (!local) {
      if (remote.status === 'incomplete' || remote.status === 'incomplete_expired' || remote.status === 'canceled') return null;
      throw new Error('Local subscription is not activated yet');
    }
    const customerId = this.getStripeId(remote.customer);
    if (local.workspaceId !== workspaceId || local.planId !== planId || !customerId || customerId !== local.workspace.stripeCustomerId) {
      throw new Error('Subscription ownership mismatch');
    }
    if (local.status === 'canceled' || remote.status === 'canceled') return null;
    if (remote.status !== 'active' && remote.status !== 'past_due' && remote.status !== 'unpaid') {
      throw new Error('Unsupported Stripe subscription status');
    }
    if (local.status !== 'active' && local.status !== 'past_due' && local.status !== 'unpaid') {
      throw new Error('Unsupported local subscription status');
    }
    const items = this.asObject(remote.items);
    if (!items || items.has_more !== false || !Array.isArray(items.data) || items.data.length !== 1) throw new Error('Invalid subscription items');
    const item = this.asObject(items.data[0]);
    const priceId = this.getStripeId(item?.price);
    if (!priceId || priceId !== local.plan.stripePriceId || item?.quantity !== 1) throw new Error('Subscription price mismatch');
    if (typeof remote.cancel_at_period_end !== 'boolean') throw new Error('Invalid cancellation flag');
    let status: SubscriptionUpdatedData['status'] = local.status;
    if (remote.status === 'unpaid') status = 'unpaid';
    if (remote.status === 'past_due' && local.status !== 'unpaid') status = 'past_due';
    // Only InvoicePaid may restore active status or extend the paid period.
    const cancelAtPeriodEnd =
      remote.cancel_at_period_end === true ||
      (
        typeof remote.cancel_at === 'number' &&
        Number.isSafeInteger(remote.cancel_at) &&
        remote.cancel_at > 0 &&
        remote.cancel_at === item?.current_period_end
      );

    return { snapshot: local, status, cancelAtPeriodEnd };
  }
}
