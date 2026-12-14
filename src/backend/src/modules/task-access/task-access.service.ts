import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

export type TaskRequest = { user?: { id: string } };

@Injectable()
export class TaskAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async require(request: TaskRequest, workspaceId: string, manage = false) {
    const actor = request.user?.id;
    if (!actor) throw new UnauthorizedException();
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: actor } },
      select: { role: { select: { name: true } } },
    });
    const role = membership?.role.name.toUpperCase();
    if (role !== 'OWNER' && role !== 'ADMIN' && (manage || role !== 'MEMBER')) {
      throw new ForbiddenException();
    }
    return actor;
  }
}
