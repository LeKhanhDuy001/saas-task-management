import type { RetryablePendingWebhookEvent } from '../../repositories/webhook-processor-repository.interface.js';

export interface LocalSubscriptionSnapshot {
  id: string;
  workspaceId: string;
  planId: string;
  stripeSubscriptionId: string | null;
  status: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: Date;
  workspace: { stripeCustomerId: string | null };
  plan: { stripePriceId: string | null };
}
export interface SubscriptionUpdatedData {
  snapshot: LocalSubscriptionSnapshot;
  status: 'active' | 'past_due' | 'unpaid';
  cancelAtPeriodEnd: boolean;
}

export interface ISubscriptionUpdatedRepository {
  findPendingEvents(limit: number): Promise<RetryablePendingWebhookEvent[]>;
  findLocalSubscription(stripeSubscriptionId: string): Promise<LocalSubscriptionSnapshot | null>;
  processUpdate(eventId: string, data: SubscriptionUpdatedData, expectedAttemptCount: number): Promise<boolean>;
  ignoreEvent(eventId: string, expectedAttemptCount: number): Promise<boolean>;
}
