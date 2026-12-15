import { Injectable } from '@nestjs/common';

import { PrismaService } from
  '../../../prisma/prisma.service.js';

import { WEBHOOK_EVENT_STATUS } from
  '../../webhooks.constants.js';

import { STRIPE_EVENT_TYPE } from
  '../webhook-processor.constants.js';

import type {
  PendingWebhookEvent,
} from '../../repositories/webhook-processor-repository.interface.js';

import type {
  ISubscriptionCancellationRepository,
  SubscriptionCancellationData,
} from './subscription-cancellation-repository.interface.js';

@Injectable()
export class SubscriptionCancellationRepository
  implements ISubscriptionCancellationRepository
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

        eventType:
          STRIPE_EVENT_TYPE.SUBSCRIPTION_DELETED,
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

  // 2. Kiểm tra Subscription nội bộ
  async hasLocalSubscription(
    stripeSubscriptionId: string,
  ): Promise<boolean> {
    const subscription =
      await this.prisma.subscription.findUnique({
        where: {
          stripeSubscriptionId,
        },

        select: {
          id: true,
        },
      });

    return subscription !== null;
  }

  // 3. Xử lý hủy Subscription
  async processCancellation(
    eventId: string,
    data: SubscriptionCancellationData,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {

      // 3.1. Giành quyền xử lý Event
      const claimed =
        await tx.webhookEvent.updateMany({
          where: {
            id: eventId,

            status:
              WEBHOOK_EVENT_STATUS.RECEIVED,

            eventType:
              STRIPE_EVENT_TYPE.SUBSCRIPTION_DELETED,
          },

          data: {
            status:
              WEBHOOK_EVENT_STATUS.PROCESSING,
          },
        });

      if (claimed.count !== 1) {
        return false;
      }

      const markProcessed = async () => {
        await tx.webhookEvent.update({
          where: {
            id: eventId,
          },

          data: {
            status:
              WEBHOOK_EVENT_STATUS.PROCESSED,

            processedAt: new Date(),

            errorMessage: null,
          },
        });
      };

      // 3.2. Khóa Workspace
      const locked =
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
            updatedAt: new Date(),
          },
        });

      if (locked.count !== 1) {
        throw new Error(
          'Workspace or Stripe customer mismatch',
        );
      }

      // 3.3. Tìm đúng Subscription bị hủy
      const subscription =
        await tx.subscription.findUnique({
          where: {
            stripeSubscriptionId:
              data.stripeSubscriptionId,
          },
        });

      // Đăng ký đã bị hủy trước khi kích hoạt Pro
      if (!subscription) {
        await markProcessed();

        return true;
      }

      // 3.4. Kiểm tra quyền sở hữu
      if (
        subscription.workspaceId !==
          data.workspaceId ||

        subscription.planId !==
          data.planId
      ) {
        throw new Error(
          'Cancellation subscription ownership mismatch',
        );
      }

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
        throw new Error(
          'Stripe customer mismatch',
        );
      }

      // 3.5. Kết thúc Subscription Pro
      if (subscription.status !== 'canceled') {
        const canceled =
          await tx.subscription.updateMany({
            where: {
              id: subscription.id,

              workspaceId:
                data.workspaceId,

              planId:
                data.planId,

              stripeSubscriptionId:
                data.stripeSubscriptionId,

              status:
                subscription.status,
            },

            data: {
              status: 'canceled',

              cancelAtPeriodEnd: false,
            },
          });

        if (canceled.count !== 1) {
          throw new Error(
            'Unable to cancel subscription',
          );
        }
      }

      // 3.6. Kiểm tra các Subscription khác
      const otherSubscription =
        await tx.subscription.findFirst({
          where: {
            workspaceId:
              data.workspaceId,

            id: {
              not: subscription.id,
            },

            OR: [
              {
                status: {
                  in: ['active', 'trialing'],
                },
              },

              {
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
            ],
          },
        });

      // Đã có Free hoặc đăng ký Stripe khác
      if (otherSubscription) {
        await markProcessed();

        return true;
      }

      // 3.7. Tìm gói Free
      const freePlan =
        await tx.plan.findUnique({
          where: {
            name_billingCycle: {
              name: 'Free',
              billingCycle: 'monthly',
            },
          },
        });

      if (
        !freePlan ||
        !freePlan.isActive ||
        Number(freePlan.price.toString()) !== 0 ||
        freePlan.stripePriceId !== null
      ) {
        throw new Error(
          'Active free plan not found',
        );
      }

      // 3.8. Tạo Subscription Free mới
      await tx.subscription.create({
        data: {
          workspaceId:
            data.workspaceId,

          planId:
            freePlan.id,

          status: 'active',

          stripeSubscriptionId: null,

          currentPeriodStart: new Date(),

          currentPeriodEnd: null,

          cancelAtPeriodEnd: false,
        },
      });

      // 3.9. Hoàn thành Event
      await markProcessed();

      return true;
    });
  }

  // 4. Bỏ qua Event không liên quan
  async ignoreEvent(
    eventId: string,
  ): Promise<boolean> {
    const result =
      await this.prisma.webhookEvent.updateMany({
        where: {
          id: eventId,

          status:
            WEBHOOK_EVENT_STATUS.RECEIVED,

          eventType:
            STRIPE_EVENT_TYPE.SUBSCRIPTION_DELETED,
        },

        data: {
          status:
            WEBHOOK_EVENT_STATUS.IGNORED,

          processedAt: new Date(),

          errorMessage: null,
        },
      });

    return result.count === 1;
  }
}