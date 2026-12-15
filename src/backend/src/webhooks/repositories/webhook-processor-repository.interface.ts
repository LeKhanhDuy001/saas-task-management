import type { Prisma, } from '../../generated/prisma/client.js';

export interface PendingWebhookEvent {
  id: string;
  providerEventId: string;
  eventType: string;
  payload: Prisma.JsonValue;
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
  ): Promise<PendingWebhookEvent[]>;

  processCheckoutCompleted(
    eventId: string,
    data: CheckoutCompletedData,
  ): Promise<boolean>;

  ignoreCheckoutEvent(
    eventId: string,
  ): Promise<boolean>;
}