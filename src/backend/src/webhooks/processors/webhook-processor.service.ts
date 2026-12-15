import { Inject, Injectable, Logger, } from '@nestjs/common';
import { isUUID, } from 'class-validator';
import type { Prisma, } from '../../generated/prisma/client.js';
import { WEBHOOK_PROCESSOR_REPOSITORY, } from './webhook-processor.constants.js';
import type {
  IWebhookProcessorRepository,
  CheckoutCompletedData,
} from '../repositories/webhook-processor-repository.interface.js';

@Injectable()
export class WebhookProcessorService {
  private readonly logger = new Logger(WebhookProcessorService.name,);

  constructor(
    @Inject(WEBHOOK_PROCESSOR_REPOSITORY)
    private readonly repository: IWebhookProcessorRepository,
  ) {}

  // 1. Xử lý một nhóm Checkout Event
  async processPendingCheckoutEvents(
    limit = 20,
  ): Promise<{
    total: number;
    processed: number;
    ignored: number;
    skipped: number;
    failed: number;
  }> {

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new Error('Invalid webhook batch size',);
    }

    const events = await this.repository.findPendingCheckoutEvents(limit);

    const result = {
      total: events.length,
      processed: 0,
      ignored: 0,
      skipped: 0,
      failed: 0,
    };

    // 2. Xử lý từng Event
    for (const event of events) {
      try {
        const checkoutData = this.extractCheckoutData(event.payload,);

        // Event không thuộc TaskFlow
        if (!checkoutData) {
          const ignored = await this.repository.ignoreCheckoutEvent(event.id);
          if (ignored) {
            result.ignored++;
          } else {
            result.skipped++;
          }

          continue;
        }

        // Event thuộc TaskFlow
        const processed =
          await this.repository
            .processCheckoutCompleted(
              event.id,
              checkoutData,
            );

        if (processed) {
          result.processed++;
        } else {
          result.skipped++;
        }

      } catch {
        result.failed++;
        this.logger.error(`Failed to process Stripe event: ${event.providerEventId}`,);
      }
    }

    return result;
  }

  // 3. Chuyển JSON thành object an toàn
  private asObject(
    value: Prisma.JsonValue | undefined,
  ): Prisma.JsonObject | null {

    if (
      value === null ||
      value === undefined ||
      typeof value !== 'object' ||
      Array.isArray(value)
    ) {
      return null;
    }

    return value;
  }

  // 4. Trích xuất dữ liệu Checkout Session
  private extractCheckoutData(
    payload: Prisma.JsonValue,
  ): CheckoutCompletedData | null {
    const event = this.asObject(payload);
    const data = this.asObject(event?.data);
    const session = this.asObject(data?.object);

    if (
      !event ||
      event.livemode !== false ||
      !session
    ) {
      throw new Error('Invalid Stripe checkout payload',);
    }

    const metadata = this.asObject(session.metadata);
    const workspaceId = metadata?.workspaceId;
    const planId = metadata?.planId;

    // Không phải Checkout được tạo bởi TaskFlow
    if (
      workspaceId === undefined &&
      planId === undefined
    ) {
      return null;
    }

    // Kiểm tra metadata
    if (
      typeof workspaceId !== 'string' ||
      !isUUID(workspaceId) ||
      typeof planId !== 'string' ||
      !isUUID(planId)
    ) {
      throw new Error('Invalid checkout metadata',);
    }

    // Kiểm tra Checkout Session
    if (
      session.object !== 'checkout.session' ||
      session.mode !== 'subscription' ||
      session.status !== 'complete' ||
      session.client_reference_id !== workspaceId
    ) {
      throw new Error('Invalid subscription checkout session',);
    }

    const stripeCustomerId = session.customer;
    const stripeSubscriptionId = session.subscription;

    // Kiểm tra Stripe ID
    if (
      typeof stripeCustomerId !== 'string' ||
      !stripeCustomerId.startsWith('cus_') ||
      typeof stripeSubscriptionId !== 'string' ||
      !stripeSubscriptionId.startsWith('sub_')
    ) {
      throw new Error('Missing Stripe customer or subscription ID',);
    }

    return {
      workspaceId,
      planId,
      stripeCustomerId,
      stripeSubscriptionId,
    };
  }
}