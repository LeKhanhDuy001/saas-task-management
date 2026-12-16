import { Inject, Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { INVOICE_PAID_REPOSITORY } from './invoice-paid.constants.js';
import type { IInvoicePaidRepository, PaidInvoiceData } from './invoice-paid-repository.interface.js';

@Injectable()
export class InvoicePaidService {
  private readonly logger = new Logger(InvoicePaidService.name);

  constructor(
    @Inject(INVOICE_PAID_REPOSITORY)
    private readonly repository: IInvoicePaidRepository,
    private readonly stripeService: StripeService,
    private readonly retryService: WebhookRetryService,
  ) {}

  async processPendingEvents(limit = 20): Promise<{
    total: number;
    processed: number;
    ignored: number;
    skipped: number;
    failed: number;
  }> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('Invalid invoice batch size');
    }

    const events = await this.repository.findPendingEvents(limit);
    const result = { total: events.length, processed: 0, ignored: 0, skipped: 0, failed: 0 };

    for (const event of events) {
      try {
        const payload = this.asObject(event.payload);
        const invoiceObject = this.asObject(this.asObject(payload?.data)?.object);
        const invoiceId = invoiceObject?.id;
        if (
          payload?.livemode !== false ||
          payload.type !== 'invoice.paid' ||
          typeof invoiceId !== 'string' || !invoiceId.startsWith('in_')
        ) {
          throw new Error('Invalid invoice paid payload');
        }

        const data = await this.verifyInvoice(invoiceId);
        if (!data) {
          const ignored = await this.repository.ignoreEvent(event.id, event.attemptCount);
          if (ignored) result.ignored++;
          else result.skipped++;
          continue;
        }

        const processed = await this.repository.processPaidInvoice(event.id, data, event.attemptCount);
        if (processed) result.processed++;
        else result.skipped++;
      } catch {
        this.logger.error(`Failed to process invoice event: ${event.providerEventId}`);
        const recorded = await this.retryService.recordFailure({
          id: event.id,
          attemptCount: event.attemptCount,
        });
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

  private toDate(value: unknown): Date {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
      throw new Error('Invalid Stripe timestamp');
    }
    const date = new Date(value * 1000);
    if (!Number.isFinite(date.getTime())) throw new Error('Invalid Stripe timestamp');
    return date;
  }

  private async verifyInvoice(invoiceId: string): Promise<PaidInvoiceData | null> {
    const invoice = this.asObject(await this.stripeService.retrieveInvoice(invoiceId));
    if (!invoice || invoice.id !== invoiceId || invoice.livemode !== false || invoice.status !== 'paid') {
      throw new Error('Invalid paid Stripe invoice');
    }
    const billingReason = invoice.billing_reason;
    if (billingReason !== 'subscription_create' && billingReason !== 'subscription_cycle') return null;

    // Xác minh liên kết invoice - subscription và metadata của cả hai.
    const parent = this.asObject(invoice.parent);
    const details = this.asObject(parent?.subscription_details);
    const subscriptionId = this.getStripeId(details?.subscription);
    if (parent?.type !== 'subscription_details' || !subscriptionId?.startsWith('sub_')) {
      throw new Error('Missing invoice subscription');
    }
    const subscription = this.asObject(await this.stripeService.retrieveSubscription(subscriptionId));
    if (!subscription || subscription.id !== subscriptionId || subscription.livemode !== false) {
      throw new Error('Invalid Stripe subscription');
    }
    const metadata = this.asObject(subscription.metadata);
    const invoiceMetadata = this.asObject(details?.metadata);
    const workspaceId = metadata?.workspaceId;
    const planId = metadata?.planId;
    if (workspaceId === undefined && planId === undefined &&
        invoiceMetadata?.workspaceId === undefined && invoiceMetadata?.planId === undefined) return null;
    if (typeof workspaceId !== 'string' || !isUUID(workspaceId) ||
        typeof planId !== 'string' || !isUUID(planId) ||
        invoiceMetadata?.workspaceId !== workspaceId || invoiceMetadata?.planId !== planId) {
      throw new Error('Invoice subscription metadata mismatch');
    }
    if (subscription.status !== 'active' || this.getStripeId(subscription.latest_invoice) !== invoiceId) {
      throw new Error('Subscription is inactive or invoice is stale');
    }
    const customerId = this.getStripeId(invoice.customer);
    if (!customerId?.startsWith('cus_') || this.getStripeId(subscription.customer) !== customerId) {
      throw new Error('Invoice customer mismatch');
    }

    // Chỉ hỗ trợ một item Pro monthly, số lượng 1, USD.
    const items = this.asObject(subscription.items);
    if (!items || items.has_more !== false || !Array.isArray(items.data) || items.data.length !== 1) {
      throw new Error('Invalid subscription items');
    }
    const item = this.asObject(items.data[0]);
    const price = this.asObject(item?.price);
    const recurring = this.asObject(price?.recurring);
    const priceId = this.getStripeId(price);
    const unitAmount = price?.unit_amount;
    const itemId = item?.id;
    if (!item || typeof itemId !== 'string' || !itemId.startsWith('si_') ||
        item.quantity !== 1 || !priceId?.startsWith('price_') || price?.currency !== 'usd' ||
        typeof unitAmount !== 'number' || !Number.isSafeInteger(unitAmount) || unitAmount <= 0 ||
        recurring?.interval !== 'month' || recurring.interval_count !== 1) {
      throw new Error('Invalid subscription price');
    }

    // Kiểm tra line item thực tế của hóa đơn, không hỗ trợ proration.
    const lines = this.asObject(invoice.lines);
    if (!lines || lines.has_more !== false || !Array.isArray(lines.data) || lines.data.length !== 1) {
      throw new Error('Invalid invoice lines');
    }
    const line = this.asObject(lines.data[0]);
    const pricing = this.asObject(line?.pricing);
    const priceDetails = this.asObject(pricing?.price_details);
    const lineParent = this.asObject(line?.parent);
    const itemDetails = this.asObject(lineParent?.subscription_item_details);
    if (!line || this.getStripeId(priceDetails?.price) !== priceId ||
        lineParent?.type !== 'subscription_item_details' ||
        this.getStripeId(itemDetails?.subscription_item) !== itemId || itemDetails?.proration !== false ||
        line.quantity !== 1 || line.amount !== unitAmount || line.currency !== 'usd') {
      throw new Error('Invoice line price or amount mismatch');
    }
    const period = this.asObject(line.period);
    const periodStart = this.toDate(period?.start);
    const periodEnd = this.toDate(period?.end);
    if (period?.start !== item.current_period_start || period?.end !== item.current_period_end ||
        periodEnd <= periodStart || periodEnd.getTime() <= Date.now() || periodStart.getTime() > Date.now()) {
      throw new Error('Invalid invoice billing period');
    }
    if (invoice.amount_due !== unitAmount || invoice.amount_paid !== unitAmount ||
        invoice.amount_remaining !== 0 || invoice.currency !== 'usd') {
      throw new Error('Invoice payment amount mismatch');
    }
    if (typeof subscription.cancel_at_period_end !== 'boolean') {
      throw new Error('Invalid subscription cancellation flag');
    }

    const cancelAtPeriodEnd =
      subscription.cancel_at_period_end === true ||
      (typeof subscription.cancel_at === 'number' &&
        Number.isSafeInteger(subscription.cancel_at) &&
        subscription.cancel_at > 0 &&
        subscription.cancel_at === item.current_period_end);
    return {
      workspaceId,
      planId,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      stripePriceId: priceId,
      stripeInvoiceId: invoiceId,
      invoiceNumber: typeof invoice.number === 'string' ? invoice.number : null,
      billingReason,
      amountDue: unitAmount,
      amountPaid: unitAmount,
      unitAmount,
      currency: 'usd',
      periodStart,
      periodEnd,
      issuedAt: this.toDate(invoice.created),
      cancelAtPeriodEnd,
    };
  }
}
