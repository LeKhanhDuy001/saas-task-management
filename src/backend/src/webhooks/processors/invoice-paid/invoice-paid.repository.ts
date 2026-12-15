import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { WEBHOOK_EVENT_STATUS } from '../../webhooks.constants.js';
import { STRIPE_EVENT_TYPE } from '../webhook-processor.constants.js';
import type { PendingWebhookEvent, } from '../../repositories/webhook-processor-repository.interface.js';
import type {
  IInvoicePaidRepository,
  PaidInvoiceData,
} from './invoice-paid-repository.interface.js';

@Injectable()
export class InvoicePaidRepository
  implements IInvoicePaidRepository
{
  constructor(private readonly prisma: PrismaService,) {}

  // 1. Tìm hóa đơn đăng ký mới đang chờ xử lý
  async findPendingEvents(
    limit: number,
  ): Promise<PendingWebhookEvent[]> {
    return this.prisma.webhookEvent.findMany({
      where: {
        status: WEBHOOK_EVENT_STATUS.RECEIVED,
        eventType: STRIPE_EVENT_TYPE.INVOICE_PAID,
        payload: {
          path: [
            'data',
            'object',
            'billing_reason',
          ],
          equals: 'subscription_create',
        },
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

  // 2. Xử lý hóa đơn trong Transaction
  async processPaidInvoice(
    eventId: string,
    data: PaidInvoiceData,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {

      // 2.1. Giành quyền xử lý Event
      const claimed =
        await tx.webhookEvent.updateMany({
          where: {
            id: eventId,
            status: WEBHOOK_EVENT_STATUS.RECEIVED,
            eventType: STRIPE_EVENT_TYPE.INVOICE_PAID,
          },
          data: {
            status: WEBHOOK_EVENT_STATUS.PROCESSING,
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

      // 2.2. Kiểm tra Plan
      const plan = await tx.plan.findUnique({
        where: {
          id: data.planId,
        },
      });

      if (
        !plan ||
        !plan.isActive ||
        plan.name !== 'Pro' ||
        plan.billingCycle !== 'monthly' ||
        plan.stripePriceId !== data.stripePriceId
      ) {
        throw new Error('Invoice plan configuration mismatch',);
      }

      // 2.3. Kiểm tra giá tiền
      const expectedAmount = Math.round(Number(plan.price.toString()) * 100,);

      if (
        expectedAmount <= 0 ||
        data.currency !== 'usd' ||
        data.unitAmount !== expectedAmount ||
        data.amountDue !== expectedAmount ||
        data.amountPaid !== expectedAmount
      ) {
        throw new Error('Invoice payment amount mismatch',);
      }

      // 2.4. Liên kết và khóa dòng Workspace
      const workspace =
        await tx.workspace.updateMany({
          where: {
            id: data.workspaceId,
            OR: [
              {
                stripeCustomerId: null,
              },
              {
                stripeCustomerId:
                  data.stripeCustomerId,
              },
            ],
          },
          data: {
            stripeCustomerId:
              data.stripeCustomerId,
          },
        });

      if (workspace.count !== 1) {
        throw new Error('Workspace or Stripe customer mismatch',);
      }

      // 2.5. Kiểm tra Invoice đã tồn tại chưa
      const existingInvoice =
        await tx.invoice.findUnique({
          where: {
            stripeInvoiceId:
              data.stripeInvoiceId,
          },
          include: {
            subscription: {
              select: {
                workspaceId: true,
                planId: true,
                stripeSubscriptionId: true,
              },
            },
          },
        });

      if (existingInvoice) {
        if (
          existingInvoice.subscription.workspaceId
            !== data.workspaceId ||

          existingInvoice.subscription.planId
            !== data.planId ||

          existingInvoice.subscription.stripeSubscriptionId
            !== data.stripeSubscriptionId
        ) {
          throw new Error('Existing invoice ownership mismatch',);
        }
        await markProcessed();
        return true;
      }

      // 2.6. Kiểm tra chu kỳ dịch vụ
      if (
        data.periodEnd <= data.periodStart ||
        data.periodEnd.getTime() <= Date.now() ||
        data.periodStart.getTime() > Date.now()
      ) {
        throw new Error( 'Invalid subscription billing period',);
      }

      // 2.7. Kiểm tra Stripe Subscription trùng
      const existingStripeSubscription =
        await tx.subscription.findUnique({
          where: {
            stripeSubscriptionId:
              data.stripeSubscriptionId,
          },
        });

      if (existingStripeSubscription) {
        throw new Error('Stripe subscription already exists',);
      }

      // 2.8. Kiểm tra đăng ký khác chưa kết thúc
      const blockingSubscription =
        await tx.subscription.findFirst({
          where: {
            workspaceId: data.workspaceId,
            stripeSubscriptionId: {
              not: null,
            },
            status: {
              notIn: [
                'canceled',
                'incomplete_expired',
              ],
            },
          },
        });

      if (blockingSubscription) {
        throw new Error('Workspace has another Stripe subscription',);
      }

      // 2.9. Tìm Subscription Free hiện tại
      const activeSubscriptions =
        await tx.subscription.findMany({
          where: {
            workspaceId:
              data.workspaceId,
            status: {
              in: ['active', 'trialing'],
            },
          },
          include: {plan: true,},
        });

      const freeSubscription = activeSubscriptions[0];

      if (
        activeSubscriptions.length !== 1 ||
        !freeSubscription ||
        freeSubscription.plan.name !== 'Free' ||
        freeSubscription.stripeSubscriptionId
      ) {
        throw new Error('Workspace is not eligible for upgrade',);
      }

      // 2.10. Kết thúc Subscription Free
      const canceled =
        await tx.subscription.updateMany({
          where: {
            id: freeSubscription.id,
            workspaceId: data.workspaceId,
            status: {
              in: ['active', 'trialing'],
            },
            stripeSubscriptionId: null,
          },
          data: {
            status: 'canceled',
            currentPeriodEnd: data.periodStart,
            cancelAtPeriodEnd: false,
          },
        });

      if (canceled.count !== 1) {
        throw new Error('Unable to close free subscription',);
      }

      // 2.11. Tạo Subscription Pro
      const proSubscription =
        await tx.subscription.create({
          data: {
            workspaceId: data.workspaceId,
            planId: data.planId,
            status: 'active',
            stripeSubscriptionId: data.stripeSubscriptionId,
            currentPeriodStart: data.periodStart,
            currentPeriodEnd: data.periodEnd,
            cancelAtPeriodEnd: data.cancelAtPeriodEnd,
          },
        });

      // 2.12. Tạo Invoice
      await tx.invoice.create({
        data: {
          subscriptionId: proSubscription.id,
          stripeInvoiceId: data.stripeInvoiceId,
          invoiceNumber: data.invoiceNumber,
          amountDue: (data.amountDue / 100).toFixed(2),
          currency: data.currency.toUpperCase(),
          status: 'paid',
          periodStart: data.periodStart,
          periodEnd: data.periodEnd,
          issuedAt: data.issuedAt,
        },
      });

      // 2.13. Đánh dấu Webhook hoàn thành
      await markProcessed();
      return true;
    });
  }

  // 3. Bỏ qua sự kiện không thuộc TaskFlow
  async ignoreEvent(
    eventId: string,
  ): Promise<boolean> {
    const result =
      await this.prisma.webhookEvent.updateMany({
        where: {
          id: eventId,
          status: WEBHOOK_EVENT_STATUS.RECEIVED,
          eventType: STRIPE_EVENT_TYPE.INVOICE_PAID,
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