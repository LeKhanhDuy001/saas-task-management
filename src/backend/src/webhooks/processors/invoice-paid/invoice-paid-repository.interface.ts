import type {
  RetryablePendingWebhookEvent,
} from '../../repositories/webhook-processor-repository.interface.js';

export interface PaidInvoiceData {
  workspaceId: string;
  planId: string;

  stripeCustomerId: string;
  stripeSubscriptionId: string;
  stripePriceId: string;
  stripeInvoiceId: string;

  invoiceNumber: string | null;

  billingReason:
    | 'subscription_create'
    | 'subscription_cycle';

  amountDue: number;
  amountPaid: number;
  unitAmount: number;

  currency: string;

  periodStart: Date;
  periodEnd: Date;
  issuedAt: Date;

  cancelAtPeriodEnd: boolean;
}

export interface IInvoicePaidRepository {
  findPendingEvents(
    limit: number,
  ): Promise<RetryablePendingWebhookEvent[]>;

  processPaidInvoice(
    eventId: string,
    data: PaidInvoiceData,
    expectedAttemptCount: number,
  ): Promise<boolean>;

  ignoreEvent(
    eventId: string,
    expectedAttemptCount: number,
  ): Promise<boolean>;
}