import type { RetryablePendingWebhookEvent } from '../../repositories/webhook-processor-repository.interface.js';

export interface SubscriptionCancellationData {
  workspaceId: string;
  planId: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
}

export interface ISubscriptionCancellationRepository {
  findPendingEvents(limit: number): Promise<RetryablePendingWebhookEvent[]>;
  hasLocalSubscription(stripeSubscriptionId: string): Promise<boolean>;
  processCancellation(eventId: string, data: SubscriptionCancellationData, expectedAttemptCount: number): Promise<boolean>;
  ignoreEvent(eventId: string, expectedAttemptCount: number): Promise<boolean>;
}
