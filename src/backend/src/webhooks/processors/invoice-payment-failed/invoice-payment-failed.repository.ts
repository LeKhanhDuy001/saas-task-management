import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { WEBHOOK_EVENT_STATUS } from '../../webhooks.constants.js';
import { STRIPE_EVENT_TYPE } from '../webhook-processor.constants.js';
import type { PendingWebhookEvent, } from '../../repositories/webhook-processor-repository.interface.js';
import type {
  FailedInvoiceData,
  IInvoicePaymentFailedRepository,
} from './invoice-payment-failed-repository.interface.js';

@Injectable()
export class InvoicePaymentFailedRepository
  implements IInvoicePaymentFailedRepository
{
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // 1. Lấy các Event chưa xử lý
  async findPendingEvents(
    limit: number,
  ): Promise<PendingWebhookEvent[]> {
    return this.prisma.webhookEvent.findMany({
      where: {
        status: WEBHOOK_EVENT_STATUS.RECEIVED,
        eventType: STRIPE_EVENT_TYPE.INVOICE_PAYMENT_FAILED,
      },
      orderBy: [
        { receivedAt: 'asc' },
        { id: 'asc' },
      ],
      take: limit,
      select: {
        id: true,
        providerEventId: true,
        eventType: true,
        payload: true,
      },
    });
  }

  // 2. Xử lý thanh toán thất bại
  async processFailedInvoice(
    eventId: string,
    data: FailedInvoiceData,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {

      // 2.1. Giành quyền xử lý Event
      const claimed =
        await tx.webhookEvent.updateMany({
          where: {
            id: eventId,
            status: WEBHOOK_EVENT_STATUS.RECEIVED,
            eventType: STRIPE_EVENT_TYPE.INVOICE_PAYMENT_FAILED,
          },

          data: {
            status:
              WEBHOOK_EVENT_STATUS.PROCESSING,
          },
        });

      if (claimed.count !== 1) {
        return false;
      }

      // Hàm đánh dấu Event đã xử lý
      const markProcessed = async () => {
        await tx.webhookEvent.update({
          where: {
            id: eventId,
          },

          data: {
            status: WEBHOOK_EVENT_STATUS.PROCESSED,
            processedAt: new Date(),
            errorMessage: null,
          },
        });
      };

      // 2.2. Thanh toán lần đầu thất bại
      if (
        data.billingReason ===
        'subscription_create'
      ) {
        await markProcessed();
        return true;
      }

      // 2.3. Tìm Subscription hiện có
      const subscription =
        await tx.subscription.findUnique({
          where: {
            stripeSubscriptionId:
              data.stripeSubscriptionId,
          },

          include: {
            plan: true,
          },
        });

      if (!subscription) {
        throw new Error('Local subscription not found',);
      }

      // 2.4. Kiểm tra Workspace và Plan
      if (
        subscription.workspaceId !==
          data.workspaceId ||

        subscription.planId !==
          data.planId ||

        subscription.plan.stripePriceId !==
          data.stripePriceId
      ) {
        throw new Error( 'Failed invoice subscription mismatch',);
      }

      // 2.5. Kiểm tra Stripe Customer
      const workspace =
        await tx.workspace.findUnique({
          where: {
            id: data.workspaceId,
          },

          select: {
            stripeCustomerId: true,
          },
        });

      if (
        !workspace ||
        workspace.stripeCustomerId !==
          data.stripeCustomerId
      ) {
        throw new Error( 'Stripe customer mismatch',);
      }

      // 2.6. Lưu Invoice chưa thanh toán
      // Không ghi đè Invoice đã tồn tại
      await tx.invoice.createMany({
        data: [
          {
            subscriptionId: subscription.id,
            stripeInvoiceId: data.stripeInvoiceId,
            invoiceNumber: data.invoiceNumber,
            amountDue: (data.amountDue / 100).toFixed(2),
            currency: data.currency.toUpperCase(),
            status: 'open',
            periodStart: data.periodStart,
            periodEnd: data.periodEnd,
            issuedAt: data.issuedAt,
          },
        ],

        skipDuplicates: true,
      });

      // 2.7. Kiểm tra Invoice thuộc đúng Subscription
      const invoice =
        await tx.invoice.findUnique({
          where: {
            stripeInvoiceId:
              data.stripeInvoiceId,
          },
          select: {
            subscriptionId: true,
            status: true,
          },
        });

      if (
        !invoice ||
        invoice.subscriptionId !==
          subscription.id
      ) {
        throw new Error( 'Existing invoice ownership mismatch',);
      }

      // 2.8. Hoàn thành Event
      await markProcessed();

      return true;
    });
  }

  // 3. Bỏ qua sự kiện không cần xử lý
  async ignoreEvent(
    eventId: string,
  ): Promise<boolean> {
    const result =
      await this.prisma.webhookEvent.updateMany({
        where: {
          id: eventId,
          status: WEBHOOK_EVENT_STATUS.RECEIVED,
          eventType: STRIPE_EVENT_TYPE.INVOICE_PAYMENT_FAILED,
        },

        data: {
          status: WEBHOOK_EVENT_STATUS.IGNORED,
          processedAt: new Date(),
          errorMessage: null,
        },
      });

    return result.count === 1;
  }
}