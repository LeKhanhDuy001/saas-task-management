import type {
  PendingWebhookEvent,
} from '../../repositories/webhook-processor-repository.interface.js';

export interface SubscriptionCancellationData {
  workspaceId: string;

  planId: string;

  stripeCustomerId: string;

  stripeSubscriptionId: string;
}

export interface ISubscriptionCancellationRepository {
  findPendingEvents(
    limit: number,
  ): Promise<PendingWebhookEvent[]>;

  hasLocalSubscription(
    stripeSubscriptionId: string,
  ): Promise<boolean>;

  processCancellation(
    eventId: string,
    data: SubscriptionCancellationData,
  ): Promise<boolean>;

  ignoreEvent(
    eventId: string,
  ): Promise<boolean>;
}