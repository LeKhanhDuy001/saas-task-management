import {
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';

import { isUUID } from 'class-validator';

import { StripeService } from
  '../../../stripe/stripe.service.js';

import {
  SUBSCRIPTION_CANCELLATION_REPOSITORY,
} from './subscription-cancellation.constants.js';

import type {
  ISubscriptionCancellationRepository,
  SubscriptionCancellationData,
} from './subscription-cancellation-repository.interface.js';

@Injectable()
export class SubscriptionCancellationService {
  private readonly logger = new Logger(
    SubscriptionCancellationService.name,
  );

  constructor(
    @Inject(SUBSCRIPTION_CANCELLATION_REPOSITORY)
    private readonly repository:
      ISubscriptionCancellationRepository,

    private readonly stripeService:
      StripeService,
  ) {}

  // 1. Xử lý một nhóm Event
  async processPendingEvents(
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
      throw new Error(
        'Invalid cancellation batch size',
      );
    }

    const events =
      await this.repository.findPendingEvents(limit);

    const result = {
      total: events.length,
      processed: 0,
      ignored: 0,
      skipped: 0,
      failed: 0,
    };

    for (const event of events) {
      try {
        const data =
          await this.verifyCancellation(
            event.payload,
          );

        // Bỏ qua Event không liên quan
        if (!data) {
          const ignored =
            await this.repository.ignoreEvent(
              event.id,
            );

          if (ignored) {
            result.ignored++;
          } else {
            result.skipped++;
          }

          continue;
        }

        // Thực hiện Transaction
        const processed =
          await this.repository
            .processCancellation(
              event.id,
              data,
            );

        if (processed) {
          result.processed++;
        } else {
          result.skipped++;
        }

      } catch {
        result.failed++;

        this.logger.error(
          `Failed to cancel subscription event: ${event.providerEventId}`,
        );
      }
    }

    return result;
  }

  // 2. Chuyển dữ liệu thành object
  private asObject(
    value: unknown,
  ): Record<string, unknown> | null {
    if (
      value === null ||
      typeof value !== 'object' ||
      Array.isArray(value)
    ) {
      return null;
    }

    return value as Record<string, unknown>;
  }

  // 3. Lấy Stripe ID
  private getStripeId(
    value: unknown,
  ): string | null {
    if (typeof value === 'string') {
      return value;
    }

    const object = this.asObject(value);

    return typeof object?.id === 'string'
      ? object.id
      : null;
  }

  // 4. Kiểm tra trạng thái kết thúc
  private isTerminalStatus(
    status: unknown,
  ): boolean {
    return (
      status === 'canceled' ||
      status === 'incomplete_expired'
    );
  }

  // 5. Xác minh sự kiện hủy
  private async verifyCancellation(
    payload: unknown,
  ): Promise<SubscriptionCancellationData | null> {

    // 5.1. Đọc dữ liệu Webhook
    const event = this.asObject(payload);

    const eventData =
      this.asObject(event?.data);

    const subscription =
      this.asObject(eventData?.object);

    const subscriptionId =
      subscription?.id;

    if (
      event?.livemode !== false ||

      event?.type !==
        'customer.subscription.deleted' ||

      subscription?.object !==
        'subscription' ||

      typeof subscriptionId !== 'string' ||

      !subscriptionId.startsWith('sub_') ||

      !this.isTerminalStatus(
        subscription.status,
      )
    ) {
      throw new Error(
        'Invalid subscription cancellation payload',
      );
    }

    // 5.2. Đọc Metadata
    const metadata =
      this.asObject(subscription.metadata);

    const workspaceId =
      metadata?.workspaceId;

    const planId =
      metadata?.planId;

    // Không có Metadata của TaskFlow
    if (
      workspaceId === undefined &&
      planId === undefined
    ) {
      const exists =
        await this.repository
          .hasLocalSubscription(subscriptionId);

      if (exists) {
        throw new Error(
          'Known subscription is missing metadata',
        );
      }

      return null;
    }

    if (
      typeof workspaceId !== 'string' ||
      !isUUID(workspaceId) ||

      typeof planId !== 'string' ||
      !isUUID(planId)
    ) {
      throw new Error(
        'Invalid cancellation metadata',
      );
    }

    // 5.3. Kiểm tra Customer
    const stripeCustomerId =
      this.getStripeId(
        subscription.customer,
      );

    if (
      !stripeCustomerId ||
      !stripeCustomerId.startsWith('cus_')
    ) {
      throw new Error(
        'Missing Stripe customer',
      );
    }

    // 5.4. Đọc Subscription hiện tại từ Stripe
    const remote = this.asObject(
      await this.stripeService
        .retrieveSubscription(subscriptionId),
    );

    if (
      !remote ||

      remote.id !== subscriptionId ||

      remote.object !== 'subscription' ||

      remote.livemode !== false ||

      !this.isTerminalStatus(remote.status)
    ) {
      throw new Error(
        'Stripe subscription has not ended',
      );
    }

    // 5.5. Kiểm tra quyền sở hữu trên Stripe
    const remoteMetadata =
      this.asObject(remote.metadata);

    if (
      this.getStripeId(remote.customer) !==
        stripeCustomerId ||

      remoteMetadata?.workspaceId !==
        workspaceId ||

      remoteMetadata?.planId !==
        planId
    ) {
      throw new Error(
        'Stripe cancellation ownership mismatch',
      );
    }

    // 5.6. Trả dữ liệu đã xác minh
    return {
      workspaceId,

      planId,

      stripeCustomerId,

      stripeSubscriptionId:
        subscriptionId,
    };
  }
}