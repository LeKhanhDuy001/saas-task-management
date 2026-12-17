import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { ISubscriptionRepository, SubscriptionRecord, } from './subscription-repository.interface.js';

@Injectable()
export class SubscriptionRepository implements ISubscriptionRepository
{
  constructor(private readonly prisma: PrismaService,) {}

  async findMembershipRole(
    workspaceId: string,
    userId: string,
  ): Promise<string | null> {
    const membership =
      await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId,
          },
        },
        select: {
          role: {
            select: {
              name: true,
            },
          },
        },
      });

    return membership?.role.name ?? null;
  }

  async findLatestByWorkspaceId(
    workspaceId: string,
  ): Promise<SubscriptionRecord | null> {
    return this.prisma.subscription.findFirst({
      where: {
        workspaceId,
      },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      select: {
        workspaceId: true,
        planId: true,
        status: true,
      },
    });
  }
}
