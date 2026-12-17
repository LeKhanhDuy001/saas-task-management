import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { EntitlementPort } from './entitlement.port.js';

type SubscriptionTransaction = Pick<
  Prisma.TransactionClient,
  'subscription'
>;

type TaskLimits = {
  maxBoards: number;
  maxStorageMb: number;
};

@Injectable()
export class PrismaEntitlementAdapter implements EntitlementPort {
  constructor(private readonly prisma: PrismaService) {}

  async getMemberLimit(
    workspaceId: string,
    transaction: SubscriptionTransaction = this.prisma,
  ): Promise<number> {
    const plan = await this.getEffectivePlan<{
      maxMembers: number;
    }>(
      workspaceId,
      (where) =>
        transaction.subscription.findMany({
          where,
          select: {
            plan: {
              select: { maxMembers: true },
            },
          },
          take: 2,
        }),
      (where) =>
        transaction.subscription.findFirst({
          where,
          select: {
            plan: {
              select: { maxMembers: true },
            },
          },
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
        }),
    );

    return plan.maxMembers;
  }

  async getTaskLimits(
    workspaceId: string,
    transaction: SubscriptionTransaction = this.prisma,
  ): Promise<TaskLimits> {
    return this.getEffectivePlan<TaskLimits>(
      workspaceId,
      (where) =>
        transaction.subscription.findMany({
          where,
          select: {
            plan: {
              select: {
                maxBoards: true,
                maxStorageMb: true,
              },
            },
          },
          take: 2,
        }),
      (where) =>
        transaction.subscription.findFirst({
          where,
          select: {
            plan: {
              select: {
                maxBoards: true,
                maxStorageMb: true,
              },
            },
          },
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
        }),
    );
  }

  private async getEffectivePlan<T>(
    workspaceId: string,
    findPaidSubscriptions: (
      where: Prisma.SubscriptionWhereInput,
    ) => Promise<{ plan: T }[]>,
    findFreeSubscription: (
      where: Prisma.SubscriptionWhereInput,
    ) => Promise<{ plan: T } | null>,
  ): Promise<T> {
    const now = new Date();

    const paidSubscriptions = await findPaidSubscriptions({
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
    });

    if (paidSubscriptions.length > 1) {
      throw new InternalServerErrorException(
        'Workspace has multiple effective paid subscriptions',
      );
    }

    const paidSubscription = paidSubscriptions[0];

    if (paidSubscription) {
      return paidSubscription.plan;
    }

    const freeSubscription = await findFreeSubscription({
      workspaceId,
      stripeSubscriptionId: null,
      plan: {
        name: 'Free',
        billingCycle: 'monthly',
        price: 0,
        isActive: true,
        stripePriceId: null,
      },
    });

    if (!freeSubscription) {
      throw new InternalServerErrorException(
        'Workspace has no valid free plan configuration',
      );
    }

    return freeSubscription.plan;
  }
}
