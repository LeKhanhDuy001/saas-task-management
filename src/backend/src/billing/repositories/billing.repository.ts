import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  IBillingRepository,
  BillingPlanRecord,
  BillingWorkspaceRecord,
  BillingSubscriptionRecord,
} from './billing-repository.interface.js';

@Injectable()
export class BillingRepository
  implements IBillingRepository
{
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async findWorkspace(
    workspaceId: string,
  ): Promise<BillingWorkspaceRecord | null> {
    return this.prisma.workspace.findUnique({
      where: {
        id: workspaceId,
      },

      select: {
        id: true,
        ownerId: true,
        stripeCustomerId: true,
      },
    });
  }

  async findPlan(
    planId: string,
  ): Promise<BillingPlanRecord | null> {
    const plan = await this.prisma.plan.findUnique({
      where: {
        id: planId,
      },

      select: {
        id: true,
        name: true,
        price: true,
        billingCycle: true,
        stripePriceId: true,
        isActive: true,
      },
    });

    if (!plan) {
      return null;
    }

    return {
      ...plan,
      price: plan.price.toString(),
    };
  }

  async findActiveSubscriptions(
    workspaceId: string,
  ): Promise<BillingSubscriptionRecord[]> {
    return this.prisma.subscription.findMany({
      where: {
        workspaceId,

        status: {
          in: ['active', 'trialing'],
        },
      },

      select: {
        id: true,
        planId: true,
        status: true,
        stripeSubscriptionId: true,

        plan: {
          select: {
            name: true,
          },
        },
      },
    });
  }

  async hasBlockingStripeSubscription(
    workspaceId: string,
  ): Promise<boolean> {
    const subscription =
      await this.prisma.subscription.findFirst({
        where: {
          workspaceId,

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

        select: {
          id: true,
        },
      });

    return subscription !== null;
  }
}