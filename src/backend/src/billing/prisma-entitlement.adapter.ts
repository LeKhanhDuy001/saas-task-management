import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';

import type {
  Prisma,
} from '../generated/prisma/client.js';

import { PrismaService } from
  '../prisma/prisma.service.js';

import type {
  EntitlementPort,
} from './entitlement.port.js';

@Injectable()
export class PrismaEntitlementAdapter
  implements EntitlementPort {
  constructor(
    private readonly prisma: PrismaService,
  ) { }

  async getMemberLimit(
    workspaceId: string,

    transaction: Pick<
      Prisma.TransactionClient,
      'subscription'
    > = this.prisma,
  ): Promise<number> {

    const now = new Date();

    // 1. Tìm Subscription Pro đã thanh toán
    const paidSubscriptions =
      await transaction.subscription.findMany({
        where: {
          workspaceId,

          status: {
            in: ['active', 'past_due'],
          },

          stripeSubscriptionId: {
            not: null,
          },

          currentPeriodStart: {
            lte: now,
          },

          currentPeriodEnd: {
            gt: now,
          },

          plan: {
            name: 'Pro',

            billingCycle: 'monthly',

            stripePriceId: {
              not: null,
            },
          },
        },

        select: {
          plan: {
            select: {
              maxMembers: true,
            },
          },
        },

        take: 2,
      });

    // 2. Phát hiện nhiều Subscription Pro hiệu lực
    if (paidSubscriptions.length > 1) {
      throw new InternalServerErrorException(
        'Workspace has multiple effective paid subscriptions',
      );
    }

    const paidSubscription =
      paidSubscriptions[0];

    // 3. Trả giới hạn Pro
    if (paidSubscription) {
      return paidSubscription.plan.maxMembers;
    }

    // 4. Không có Pro hợp lệ:
    // tìm cấu hình Free từ lịch sử Workspace
    const freeSubscription =
      await transaction.subscription.findFirst({
        where: {
          workspaceId,

          stripeSubscriptionId: null,

          plan: {
            name: 'Free',

            billingCycle: 'monthly',

            price: 0,

            isActive: true,

            stripePriceId: null,
          },
        },

        select: {
          plan: {
            select: {
              maxMembers: true,
            },
          },
        },

        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
      });

    // 5. Kiểm tra cấu hình Free
    if (!freeSubscription) {
      throw new InternalServerErrorException(
        'Workspace has no valid free plan configuration',
      );
    }

    // 6. Trả giới hạn Free
    return freeSubscription.plan.maxMembers;
  }
}