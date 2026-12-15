import { Inject, Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { INVOICE_PAYMENT_FAILED_REPOSITORY } from './invoice-payment-failed.constants.js';
import type { IInvoicePaymentFailedRepository, FailedInvoiceData } from './invoice-payment-failed-repository.interface.js';

@Injectable()
export class InvoicePaymentFailedService {
  private readonly logger = new Logger(InvoicePaymentFailedService.name);
  constructor(
    @Inject(INVOICE_PAYMENT_FAILED_REPOSITORY) private readonly repository: IInvoicePaymentFailedRepository,
    private readonly stripeService: StripeService,
    private readonly retryService: WebhookRetryService,
  ) {}

  async processPendingEvents(limit = 20): Promise<{ total: number; processed: number; ignored: number; skipped: number; failed: number }> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid payment failure batch size');
    const events = await this.repository.findPendingEvents(limit);
    const result = { total: events.length, processed: 0, ignored: 0, skipped: 0, failed: 0 };
    for (const event of events) {
      try {
        const data = await this.verify(event.payload);
        if (!data) {
          const ignored = await this.repository.ignoreEvent(event.id, event.attemptCount);
          if (ignored) result.ignored++;
          else result.skipped++;
          continue;
        }
        const processed = await this.repository.processFailedInvoice(event.id, data, event.attemptCount);
        if (processed) result.processed++;
        else result.skipped++;
      } catch {
        this.logger.error(`Failed to process payment failure: ${event.providerEventId}`);
        const recorded = await this.retryService.recordFailure({ id: event.id, attemptCount: event.attemptCount });
        if (recorded) result.failed++;
        else result.skipped++;
      }
    }
    return result;
  }

  private asObject(value: unknown): Record<string, unknown> | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  }

  private getStripeId(value: unknown): string | null {
    if (typeof value === 'string') return value;
    const object = this.asObject(value);
    return typeof object?.id === 'string' ? object.id : null;
  }

  private async verify(payload: unknown): Promise<FailedInvoiceData | null> {
    const event = this.asObject(payload);
    const object = this.asObject(this.asObject(event?.data)?.object);
    const invoiceId = object?.id;
    if (event?.livemode !== false || event.type !== 'invoice.payment_failed' ||
        typeof invoiceId !== 'string' || !invoiceId.startsWith('in_')) {
      throw new Error('Invalid invoice payment failure payload');
    }
    const invoice = this.asObject(await this.stripeService.retrieveInvoice(invoiceId));
    if (!invoice || invoice.id !== invoiceId || invoice.livemode !== false) throw new Error('Invalid Stripe invoice');
    if (invoice.status === 'paid' || invoice.status === 'void' || invoice.status === 'uncollectible') return null;
    if (invoice.status !== 'open') throw new Error('Invalid failed invoice status');
    const billingReason = invoice.billing_reason;
    if (billingReason !== 'subscription_create' && billingReason !== 'subscription_cycle') return null;
    const parent = this.asObject(invoice.parent);
    const details = this.asObject(parent?.subscription_details);
    const metadata = this.asObject(details?.metadata);
    const workspaceId = metadata?.workspaceId;
    const planId = metadata?.planId;
    if (workspaceId === undefined && planId === undefined) return null;
    if (typeof workspaceId !== 'string' || !isUUID(workspaceId) || typeof planId !== 'string' || !isUUID(planId)) {
      throw new Error('Invalid invoice metadata');
    }
    const stripeSubscriptionId = this.getStripeId(details?.subscription);
    const stripeCustomerId = this.getStripeId(invoice.customer);
    if (parent?.type !== 'subscription_details' || !stripeSubscriptionId?.startsWith('sub_') || !stripeCustomerId?.startsWith('cus_')) {
      throw new Error('Invalid invoice subscription or customer');
    }
    const lines = this.asObject(invoice.lines);
    if (!lines || lines.has_more !== false || !Array.isArray(lines.data) || lines.data.length !== 1) {
      throw new Error('Invalid invoice lines');
    }
    const line = this.asObject(lines.data[0]);
    const priceDetails = this.asObject(this.asObject(line?.pricing)?.price_details);
    const stripePriceId = this.getStripeId(priceDetails?.price);
    const lineParent = this.asObject(line?.parent);
    const itemDetails = this.asObject(lineParent?.subscription_item_details);
    if (!line || !stripePriceId?.startsWith('price_') || lineParent?.type !== 'subscription_item_details' ||
        itemDetails?.proration !== false || line.quantity !== 1 || line.currency !== 'usd') {
      throw new Error('Invalid failed invoice line');
    }
    const amountDue = invoice.amount_due;
    const remaining = invoice.amount_remaining;
    if (typeof amountDue !== 'number' || !Number.isSafeInteger(amountDue) || amountDue <= 0 ||
        typeof remaining !== 'number' || !Number.isSafeInteger(remaining) || remaining <= 0 ||
        remaining > amountDue || invoice.currency !== 'usd') throw new Error('Invalid failed invoice amount');
    const period = this.asObject(line.period);
    const periodStart = this.toDate(period?.start);
    const periodEnd = this.toDate(period?.end);
    if (periodEnd <= periodStart) throw new Error('Invalid invoice billing period');
    return {
      workspaceId, planId, stripeCustomerId, stripeSubscriptionId, stripeInvoiceId: invoiceId, stripePriceId,
      invoiceNumber: typeof invoice.number === 'string' ? invoice.number : null,
      billingReason, amountDue, currency: 'usd', periodStart, periodEnd, issuedAt: this.toDate(invoice.created),
    };
  }

  private toDate(value: unknown): Date {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid Stripe timestamp');
    const date = new Date(value * 1000);
    if (!Number.isFinite(date.getTime())) throw new Error('Invalid Stripe timestamp');
    return date;
  }
}
