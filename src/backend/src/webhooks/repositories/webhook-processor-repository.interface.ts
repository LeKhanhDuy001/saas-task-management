import type {
  Prisma,
} from '../../generated/prisma/client.js';

export interface PendingWebhookEvent {
  id: string;

  providerEventId: string;

  eventType: string;

  payload: Prisma.JsonValue;
}

export interface RetryablePendingWebhookEvent
  extends PendingWebhookEvent {
  attemptCount: number;
}

export interface CheckoutCompletedData {
  workspaceId: string;

  planId: string;

  stripeCustomerId: string;

  stripeSubscriptionId: string;
}

export interface IWebhookProcessorRepository {
  findPendingCheckoutEvents(
    limit: number,
  ): Promise<RetryablePendingWebhookEvent[]>;

  processCheckoutCompleted(
    eventId: string,

    data: CheckoutCompletedData,

    expectedAttemptCount: number,
  ): Promise<boolean>;

  ignoreCheckoutEvent(
    eventId: string,

    expectedAttemptCount: number,
  ): Promise<boolean>;
}