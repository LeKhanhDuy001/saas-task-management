import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { WEBHOOK_EVENT_STATUS } from '../webhooks.constants.js';
import { STRIPE_EVENT_TYPE } from '../processors/webhook-processor.constants.js';

import type {
  IWebhookProcessorRepository,
  PendingWebhookEvent,
  CheckoutCompletedData,
} from './webhook-processor-repository.interface.js';

@Injectable()
export class WebhookProcessorRepository implements IWebhookProcessorRepository
{
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // 1. Lấy các Checkout Event đang chờ xử lý
  async findPendingCheckoutEvents(
    limit: number,
  ): Promise<PendingWebhookEvent[]> {
    return this.prisma.webhookEvent.findMany({
      where: {
        status: WEBHOOK_EVENT_STATUS.RECEIVED,
        eventType:
          STRIPE_EVENT_TYPE.CHECKOUT_COMPLETED,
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

  // 2. Xử lý Checkout Completed bằng transaction
  async processCheckoutCompleted(
    eventId: string,
    data: CheckoutCompletedData,
  ): Promise<boolean> {

    return this.prisma.$transaction(async (tx) => {

      // 2.1. Giành quyền xử lý Event
      const claimed =
        await tx.webhookEvent.updateMany({
          where: {
            id: eventId,
            status: WEBHOOK_EVENT_STATUS.RECEIVED,
            eventType: STRIPE_EVENT_TYPE.CHECKOUT_COMPLETED,
          },
          data: {
            status: WEBHOOK_EVENT_STATUS.PROCESSING,
          },
        });

      // Event đã được xử lý bởi tiến trình khác
      if (claimed.count !== 1) {
        return false;
      }

      // 2.2. Kiểm tra Plan trong database
      const plan = await tx.plan.findUnique({
        where: {
          id: data.planId,
        },
        select: {
          name: true,
          billingCycle: true,
          stripePriceId: true,
          isActive: true,
        },
      });

      if (
        !plan ||
        !plan.isActive ||
        plan.name !== 'Pro' ||
        plan.billingCycle !== 'monthly' ||
        !plan.stripePriceId
      ) {
        throw new Error('Invalid plan for Stripe checkout event',);
      }

      // 2.3. Liên kết Stripe Customer với Workspace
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
        throw new Error('Workspace not found or Stripe customer mismatch',);
      }

      // 2.4. Đánh dấu Event đã xử lý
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

      return true;
    });
  }

  // 3. Bỏ qua Event không thuộc nghiệp vụ TaskFlow
  async ignoreCheckoutEvent(
    eventId: string,
  ): Promise<boolean> {
    const result =
      await this.prisma.webhookEvent.updateMany({
        where: {
          id: eventId,
          status: WEBHOOK_EVENT_STATUS.RECEIVED,
          eventType: STRIPE_EVENT_TYPE.CHECKOUT_COMPLETED,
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