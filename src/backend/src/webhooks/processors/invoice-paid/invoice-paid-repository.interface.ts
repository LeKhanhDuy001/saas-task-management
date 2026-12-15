import type {
  PendingWebhookEvent,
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
  ): Promise<PendingWebhookEvent[]>;

  processPaidInvoice(
    eventId: string,
    data: PaidInvoiceData,
  ): Promise<boolean>;

  ignoreEvent(
    eventId: string,
  ): Promise<boolean>;
}