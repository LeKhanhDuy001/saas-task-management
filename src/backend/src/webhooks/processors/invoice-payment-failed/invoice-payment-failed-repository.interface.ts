import type { RetryablePendingWebhookEvent } from '../../repositories/webhook-processor-repository.interface.js';

export interface FailedInvoiceData {
  workspaceId: string;
  planId: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  stripeInvoiceId: string;
  stripePriceId: string;
  invoiceNumber: string | null;
  billingReason: 'subscription_create' | 'subscription_cycle';
  amountDue: number;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
  issuedAt: Date;
}

export interface IInvoicePaymentFailedRepository {
  findPendingEvents(limit: number): Promise<RetryablePendingWebhookEvent[]>;
  processFailedInvoice(eventId: string, data: FailedInvoiceData, expectedAttemptCount: number): Promise<boolean>;
  ignoreEvent(eventId: string, expectedAttemptCount: number): Promise<boolean>;
}
