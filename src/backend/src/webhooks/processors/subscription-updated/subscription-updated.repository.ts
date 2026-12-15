import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { WEBHOOK_EVENT_STATUS } from '../../webhooks.constants.js';
import { STRIPE_EVENT_TYPE } from '../webhook-processor.constants.js';
import type { PendingWebhookEvent, } from '../../repositories/webhook-processor-repository.interface.js';
import type {
  ISubscriptionUpdatedRepository,
  LocalSubscriptionSnapshot,
  SubscriptionUpdatedData,
} from './subscription-updated-repository.interface.js';

@Injectable()
export class SubscriptionUpdatedRepository
  implements ISubscriptionUpdatedRepository
{
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // 1. Lấy các Event chưa được xử lý
  async findPendingEvents(
    limit: number,
  ): Promise<PendingWebhookEvent[]> {
    return this.prisma.webhookEvent.findMany({
      where: {
        status: WEBHOOK_EVENT_STATUS.RECEIVED,
        eventType: STRIPE_EVENT_TYPE.SUBSCRIPTION_UPDATED,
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

  // 2. Tìm Subscription trong PostgreSQL
  async findLocalSubscription(
    stripeSubscriptionId: string,
  ): Promise<LocalSubscriptionSnapshot | null> {
    return this.prisma.subscription.findUnique({
      where: {
        stripeSubscriptionId,
      },

      select: {
        id: true,
        workspaceId: true,
        planId: true,
        stripeSubscriptionId: true,
        status: true,
        currentPeriodEnd: true,
        cancelAtPeriodEnd: true,
        updatedAt: true,
        workspace: {
          select: {
            stripeCustomerId: true,
          },
        },

        plan: {
          select: {
            stripePriceId: true,
          },
        },
      },
    });
  }

  // 3. Đồng bộ trạng thái Subscription
  async processUpdate(
    eventId: string,
    data: SubscriptionUpdatedData,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {

      // 3.1. Giành quyền xử lý Event
      const claimed =
        await tx.webhookEvent.updateMany({
          where: {
            id: eventId,
            status: WEBHOOK_EVENT_STATUS.RECEIVED,
            eventType: STRIPE_EVENT_TYPE.SUBSCRIPTION_UPDATED,
          },
          data: {
            status:
              WEBHOOK_EVENT_STATUS.PROCESSING,
          },
        });

      if (claimed.count !== 1) {
        return false;
      }

      const snapshot = data.snapshot;

      // 3.2. Cập nhật nếu Snapshot vẫn còn hợp lệ
      const updated =
        await tx.subscription.updateMany({
          where: {
            id: snapshot.id,
            workspaceId: snapshot.workspaceId,
            planId: snapshot.planId,
            stripeSubscriptionId: snapshot.stripeSubscriptionId,
            status: snapshot.status,
            updatedAt: snapshot.updatedAt,
            currentPeriodEnd: snapshot.currentPeriodEnd,
            cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
          },
          data: {
            status: data.status,
            cancelAtPeriodEnd: data.cancelAtPeriodEnd,
          },
        });

      if (updated.count !== 1) {
        throw new Error(
          'Subscription changed during synchronization',
        );
      }

      // 3.3. Đánh dấu Event hoàn thành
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

  // 4. Bỏ qua Event không cần xử lý
  async ignoreEvent(
    eventId: string,
  ): Promise<boolean> {
    const result =
      await this.prisma.webhookEvent.updateMany({
        where: {
          id: eventId,
          status: WEBHOOK_EVENT_STATUS.RECEIVED,
          eventType: STRIPE_EVENT_TYPE.SUBSCRIPTION_UPDATED,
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