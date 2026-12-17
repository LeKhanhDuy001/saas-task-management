import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { IPortalRepository, PortalWorkspace } from './portal-repository.interface.js';

@Injectable()
export class PortalRepository implements IPortalRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findOwnedWorkspace(workspaceId: string, userId: string): Promise<PortalWorkspace | null> {
    return this.prisma.workspace.findFirst({
      where: { id: workspaceId, ownerId: userId },
      select: { id: true, stripeCustomerId: true },
    });
  }
}
