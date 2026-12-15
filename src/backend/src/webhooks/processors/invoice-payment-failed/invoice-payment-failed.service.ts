import { Inject, Injectable, Logger, } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { StripeService } from '../../../stripe/stripe.service.js';
import { INVOICE_PAYMENT_FAILED_REPOSITORY, } from './invoice-payment-failed.constants.js';
import type {
  FailedInvoiceData,
  IInvoicePaymentFailedRepository,
} from './invoice-payment-failed-repository.interface.js';

@Injectable()
export class InvoicePaymentFailedService {
  private readonly logger = new Logger(InvoicePaymentFailedService.name,);

  constructor(
    @Inject(INVOICE_PAYMENT_FAILED_REPOSITORY)
    private readonly repository: IInvoicePaymentFailedRepository,
    private readonly stripeService: StripeService,
  ) {}

  // 1. Xử lý một nhóm Event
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
      throw new Error( 'Invalid failed invoice batch size',);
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
        // 2. Đọc Webhook Payload
        const payload = this.asObject(event.payload,);
        const eventData = this.asObject(payload?.data,);
        const invoiceObject = this.asObject(eventData?.object,);
        const invoiceId = invoiceObject?.id;

        if (
          payload?.livemode !== false ||

          payload?.type !==
            'invoice.payment_failed' ||

          typeof invoiceId !== 'string' ||

          !invoiceId.startsWith('in_')
        ) {
          throw new Error('Invalid failed invoice payload',);
        }

        // 3. Kiểm tra Invoice trên Stripe
        const invoice = await this.verifyFailedInvoice(invoiceId,);

        // 4. Bỏ qua Event không cần xử lý
        if (!invoice) {
          const ignored =
            await this.repository.ignoreEvent(
              event.id,
            );

          if (ignored) {
            result.ignored++;
          } else {
            result.skipped++;
          }

          continue;
        }

        // 5. Lưu thông tin thất bại
        const processed =
          await this.repository
            .processFailedInvoice(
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

        this.logger.error(
          `Failed to process payment failure: ${event.providerEventId}`,
        );
      }
    }

    return result;
  }

  // 6. Helper chuyển dữ liệu thành object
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

  // 7. Helper lấy Stripe ID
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

  // 8. Helper chuyển timestamp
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

  // 9. Xác minh Invoice thất bại
  private async verifyFailedInvoice(
    invoiceId: string,
  ): Promise<FailedInvoiceData | null> {

    const invoice = this.asObject(
      await this.stripeService.retrieveInvoice(invoiceId),
    );

    if (
      !invoice ||
      invoice.id !== invoiceId ||
      invoice.livemode !== false
    ) {
      throw new Error( 'Invalid Stripe invoice',);
    }

    // 9.1. Invoice đã được thanh toán
    // hoặc đã kết thúc thì không ghi nhận open
    if (
      invoice.status === 'paid' ||
      invoice.status === 'void' ||
      invoice.status === 'uncollectible'
    ) {
      return null;
    }

    if (invoice.status !== 'open') {
      throw new Error('Unexpected failed invoice status',);
    }

    // 9.2. Xác định loại hóa đơn
    const billingReason = invoice.billing_reason;

    if (
      billingReason !== 'subscription_create' &&
      billingReason !== 'subscription_cycle'
    ) {
      return null;
    }

    // 9.3. Đọc Subscription Details
    const parent = this.asObject(invoice.parent,);

    if (
      parent?.type !== 'subscription_details'
    ) {
      throw new Error('Invoice has no subscription details',);
    }

    const subscriptionDetails = this.asObject(parent.subscription_details,);
    const metadata = this.asObject(subscriptionDetails?.metadata,);
    const workspaceId = metadata?.workspaceId;
    const planId = metadata?.planId;

    // Không phải Invoice của TaskFlow
    if (
      workspaceId === undefined &&
      planId === undefined
    ) {
      return null;
    }

    if (
      typeof workspaceId !== 'string' ||
      !isUUID(workspaceId) ||

      typeof planId !== 'string' ||
      !isUUID(planId)
    ) {
      throw new Error('Invalid failed invoice metadata',);
    }

    // 9.4. Kiểm tra Stripe ID
    const stripeSubscriptionId = this.getStripeId(subscriptionDetails?.subscription,);
    const stripeCustomerId = this.getStripeId(invoice.customer,);

    if (
      !stripeSubscriptionId ||
      !stripeSubscriptionId.startsWith('sub_') ||

      !stripeCustomerId ||
      !stripeCustomerId.startsWith('cus_')
    ) {
      throw new Error('Missing Stripe customer or subscription',);
    }

    // 9.5. Kiểm tra Invoice Line Item
    const lines = this.asObject(invoice.lines,);

    if (
      !lines ||
      lines.has_more !== false ||
      !Array.isArray(lines.data) ||
      lines.data.length !== 1
    ) {
      throw new Error('Invalid failed invoice line items',);
    }

    const line = this.asObject(lines.data[0],);
    const pricing = this.asObject(line?.pricing,);
    const priceDetails = this.asObject(pricing?.price_details,);
    const stripePriceId = this.getStripeId(priceDetails?.price,);
    const lineParent = this.asObject(line?.parent,);
    const itemDetails = this.asObject(lineParent?.subscription_item_details,);

    if (
      !stripePriceId ||
      !stripePriceId.startsWith('price_') ||

      lineParent?.type !==
        'subscription_item_details' ||

      itemDetails?.proration !== false ||

      line?.quantity !== 1 ||
      line?.currency !== 'usd'
    ) {
      throw new Error('Invalid failed invoice price',);
    }

    // 9.6. Kiểm tra số tiền
    const amountDue = invoice.amount_due;
    const amountRemaining = invoice.amount_remaining;

    if (
      typeof amountDue !== 'number' ||
      !Number.isSafeInteger(amountDue) ||
      amountDue <= 0 ||

      typeof amountRemaining !== 'number' ||
      !Number.isSafeInteger(amountRemaining) ||
      amountRemaining <= 0 ||
      amountRemaining > amountDue ||

      invoice.currency !== 'usd'
    ) {
      throw new Error('Invalid failed invoice amount',);
    }

    // 9.7. Chu kỳ của Invoice
    const period = this.asObject(line?.period,);
    const periodStart = this.toDate(period?.start);
    const periodEnd = this.toDate(period?.end);

    if (periodEnd <= periodStart) {
      throw new Error('Invalid failed invoice period',);
    }

    // 9.8. Trả dữ liệu đã xác minh
    return {
      workspaceId,
      planId,
      stripeCustomerId,
      stripeSubscriptionId,
      stripeInvoiceId: invoiceId,
      stripePriceId,
      invoiceNumber:
        typeof invoice.number === 'string'
          ? invoice.number
          : null,
      billingReason,
      amountDue,
      currency: 'usd',
      periodStart,
      periodEnd,
      issuedAt: this.toDate(invoice.created),
    };
  }
}