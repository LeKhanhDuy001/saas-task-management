import { Inject, Injectable, Logger, } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { StripeService } from '../../../stripe/stripe.service.js';
import { INVOICE_PAID_REPOSITORY } from './invoice-paid.constants.js';
import type { IInvoicePaidRepository, PaidInvoiceData, } from './invoice-paid-repository.interface.js';

@Injectable()
export class InvoicePaidService {
  private readonly logger = new Logger(InvoicePaidService.name,);

  constructor(
    @Inject(INVOICE_PAID_REPOSITORY)
    private readonly repository: IInvoicePaidRepository,
    private readonly stripeService: StripeService,
  ) { }

  // 1. Xử lý một nhóm Invoice Event
  async processPendingEvents(
    limit = 20,
  ): Promise<{
    total: number;
    processed: number;
    ignored: number;
    skipped: number;
    failed: number;
  }> {
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new Error('Invalid invoice batch size',);
    }

    const events = await this.repository.findPendingEvents(limit);

    const result = {
      total: events.length,
      processed: 0,
      ignored: 0,
      skipped: 0,
      failed: 0,
    };

    for (const event of events) {
      try {
        // 2. Kiểm tra Webhook payload
        const payload = this.asObject(event.payload,);
        const eventData = this.asObject(payload?.data,);
        const invoiceObject = this.asObject(eventData?.object,);
        const invoiceId = invoiceObject?.id;

        if (
          payload?.livemode !== false ||
          payload?.type !== 'invoice.paid' ||
          typeof invoiceId !== 'string' ||
          !invoiceId.startsWith('in_')
        ) {
          throw new Error('Invalid invoice webhook payload',);
        }

        // 3. Xác minh dữ liệu từ Stripe
        const invoice = await this.verifyInvoice(invoiceId);

        // Không phải Subscription của TaskFlow
        if (!invoice) {
          const ignored = await this.repository.ignoreEvent(event.id,);

          if (ignored) {
            result.ignored++;
          } else {
            result.skipped++;
          }
          continue;
        }

        // 4. Cập nhật database
        const processed =
          await this.repository
            .processPaidInvoice(
              event.id,
              invoice,
            );

        if (processed) {
          result.processed++;
        } else {
          result.skipped++;
        }

      } catch {
        result.failed++;
        this.logger.error(`Failed to process invoice event: ${event.providerEventId}`,);
      }
    }

    return result;
  }

  // 5. Chuyển dữ liệu unknown thành object
  private asObject(
    value: unknown,
  ): Record<string, unknown> | null {
    if (
      value === null ||
      typeof value !== 'object' ||
      Array.isArray(value)
    ) {
      return null;
    }

    return value as Record<string, unknown>;
  }

  // 6. Lấy Stripe ID từ string hoặc object
  private getStripeId(
    value: unknown,
  ): string | null {
    if (typeof value === 'string') {
      return value;
    }

    const object = this.asObject(value);

    return typeof object?.id === 'string'
      ? object.id
      : null;
  }

  // 7. Chuyển Unix timestamp thành Date
  private toDate(value: unknown): Date {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value <= 0
    ) {
      throw new Error('Invalid Stripe timestamp',);
    }

    const date = new Date(value * 1000);

    if (!Number.isFinite(date.getTime())) {
      throw new Error('Invalid Stripe date',);
    }

    return date;
  }

  // 8. Xác minh hóa đơn thực tế
  private async verifyInvoice(
    invoiceId: string,
  ): Promise<PaidInvoiceData | null> {

    const invoice = this.asObject(
      await this.stripeService
        .retrieveInvoice(invoiceId),
    );

    if (
      !invoice ||
      invoice.id !== invoiceId ||
      invoice.livemode !== false ||
      invoice.status !== 'paid'
    ) {
      throw new Error(
        'Invoice is not eligible for activation',
      );
    }

    const billingReason = invoice.billing_reason;

    if (
      billingReason !== 'subscription_create' &&
      billingReason !== 'subscription_cycle'
    ) {
      return null;
    }

    // 8.1. Lấy Subscription ID
    const parent = this.asObject(invoice.parent);
    const subscriptionDetails =
      this.asObject(
        parent?.subscription_details,
      );
    const subscriptionId =
      this.getStripeId(
        subscriptionDetails?.subscription,
      );

    if (
      parent?.type !== 'subscription_details' ||
      !subscriptionId ||
      !subscriptionId.startsWith('sub_')
    ) {
      throw new Error('Invoice has no subscription',);
    }

    // 8.2. Lấy Subscription hiện tại
    const subscription = this.asObject(
      await this.stripeService
        .retrieveSubscription(subscriptionId),
    );

    if (!subscription) {
      throw new Error('Stripe subscription not found',);
    }

    // 8.3. Đọc Metadata
    const metadata = this.asObject(subscription.metadata,);
    const invoiceMetadata = this.asObject(subscriptionDetails?.metadata,);
    const workspaceId = metadata?.workspaceId;
    const planId = metadata?.planId;

    if (
      workspaceId === undefined &&
      planId === undefined &&
      invoiceMetadata?.workspaceId === undefined &&
      invoiceMetadata?.planId === undefined
    ) {
      return null;
    }

    if (
      typeof workspaceId !== 'string' ||
      !isUUID(workspaceId) ||

      typeof planId !== 'string' ||
      !isUUID(planId) ||

      invoiceMetadata?.workspaceId !== workspaceId ||

      invoiceMetadata?.planId !== planId
    ) {
      throw new Error('Invoice subscription metadata mismatch',);
    }

    // 8.4. Kiểm tra Subscription hiện tại
    if (
      subscription.id !== subscriptionId ||
      subscription.livemode !== false ||
      subscription.status !== 'active' ||

      this.getStripeId(
        subscription.latest_invoice,
      ) !== invoiceId
    ) {
      throw new Error('Stripe subscription is not eligible',);
    }

    // 8.5. Kiểm tra Customer
    const customerId = this.getStripeId(invoice.customer);

    if (
      !customerId ||
      !customerId.startsWith('cus_') ||

      this.getStripeId(
        subscription.customer,
      ) !== customerId
    ) {
      throw new Error('Stripe customer mismatch',);
    }

    // 8.6. Kiểm tra Subscription Item
    const items = this.asObject(subscription.items,);

    if (
      !items ||
      items.has_more !== false ||
      !Array.isArray(items.data) ||
      items.data.length !== 1
    ) {
      throw new Error('Invalid subscription items',);
    }

    const item = this.asObject(items.data[0],);
    const price = this.asObject(item?.price,);
    const recurring = this.asObject(price?.recurring,);
    const stripePriceId = this.getStripeId(item?.price,);
    const unitAmount = price?.unit_amount;

    if (
      !stripePriceId ||
      !stripePriceId.startsWith('price_') ||
      item?.quantity !== 1 ||
      price?.currency !== 'usd' ||

      typeof unitAmount !== 'number' ||
      !Number.isSafeInteger(unitAmount) ||
      unitAmount <= 0 ||

      recurring?.interval !== 'month' ||
      recurring?.interval_count !== 1
    ) {
      throw new Error('Invalid subscription price',);
    }

    // 8.7. Kiểm tra Invoice Line Item
    const lines = this.asObject(invoice.lines,);

    if (
      !lines ||
      lines.has_more !== false ||
      !Array.isArray(lines.data) ||
      lines.data.length !== 1
    ) {
      throw new Error('Invalid invoice line items',);
    }

    const line = this.asObject(lines.data[0],);
    const pricing = this.asObject(line?.pricing,);
    const priceDetails = this.asObject(pricing?.price_details,);
    const lineParent = this.asObject(line?.parent,);
    const lineSubscriptionDetails =
      this.asObject(
        lineParent?.subscription_item_details,
      );

    if (
      this.getStripeId(
        priceDetails?.price,
      ) !== stripePriceId ||

      lineParent?.type !==
      'subscription_item_details' ||

      lineSubscriptionDetails?.subscription_item
      !== item?.id ||

      lineSubscriptionDetails?.proration !== false ||

      line?.quantity !== 1 ||
      line?.amount !== unitAmount ||
      line?.currency !== 'usd'
    ) {
      throw new Error('Invoice line price mismatch',);
    }

    // 8.8. Kiểm tra chu kỳ thanh toán
    const linePeriod = this.asObject(line?.period,);
    const periodStart = this.toDate(item?.current_period_start,);
    const periodEnd = this.toDate(item?.current_period_end,);

    if (
      linePeriod?.start !==
      item?.current_period_start ||

      linePeriod?.end !==
      item?.current_period_end ||

      periodEnd <= periodStart ||

      periodEnd.getTime() <= Date.now() ||

      periodStart.getTime() > Date.now()
    ) {
      throw new Error('Invalid invoice billing period',);
    }

    // 8.9. Kiểm tra số tiền hóa đơn
    const amountDue = invoice.amount_due;
    const amountPaid = invoice.amount_paid;

    if (
      typeof amountDue !== 'number' ||
      typeof amountPaid !== 'number' ||

      amountDue !== unitAmount ||
      amountPaid !== unitAmount ||

      invoice.amount_remaining !== 0 ||

      invoice.currency !== 'usd'
    ) {
      throw new Error('Invalid invoice payment amount',);
    }

    // 8.10. Trả dữ liệu đã xác minh
    return {
      workspaceId,
      planId,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      stripePriceId,
      stripeInvoiceId: invoiceId,
      invoiceNumber:
        typeof invoice.number === 'string'
          ? invoice.number
          : null,
      billingReason,
      amountDue,
      amountPaid,
      unitAmount,
      currency: 'usd',
      periodStart,
      periodEnd,
      issuedAt: this.toDate(invoice.created),
      cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
    };
  }
}