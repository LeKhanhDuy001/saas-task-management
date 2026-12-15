import { Injectable, InternalServerErrorException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { EntitlementPort } from './entitlement.port.js';

@Injectable()
export class PrismaEntitlementAdapter implements EntitlementPort {
  constructor(private readonly prisma: PrismaService) {}

  async getTaskLimits(
    workspaceId: string,
    transaction: Pick<Prisma.TransactionClient, 'subscription'> = this.prisma,
  ) {
    const subscription = await transaction.subscription.findFirst({
      where: { workspaceId, status: { in: ['active', 'trialing'] } },
      select: { plan: { select: { maxBoards: true, maxStorageMb: true } } },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) throw new InternalServerErrorException('Workspace has no active plan');
    return subscription.plan;
  }

  // BR17, BR58: read the tenant limit from the active plan inside its transaction.
  async getMemberLimit(
    workspaceId: string,
    transaction: Pick<Prisma.TransactionClient, 'subscription'> = this.prisma,
  ): Promise<number> {
    const subscription = await transaction.subscription.findFirst({
      where: {
        workspaceId,
        status: { in: ['active', 'trialing'] },
      },
      include: { plan: { select: { maxMembers: true } } },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) {
      throw new InternalServerErrorException(
        'Workspace has no active plan for member limit enforcement',
      );
    }
    return subscription.plan.maxMembers;
  }
}
