import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { AuthenticatedUser } from './authenticated-user.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class WorkspaceMemberGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  // BR14, BR22, BR56-BR57: authorize the requested tenant on every protected route.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      params: { workspaceId?: string };
      user: AuthenticatedUser;
    }>();
    const { workspaceId } = request.params;
    if (!workspaceId || !request.user?.id) {
      throw new ForbiddenException('Workspace membership is required');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: request.user.id },
      },
      select: { id: true },
    });
    if (!membership) {
      throw new ForbiddenException('You are not a member of this Workspace');
    }
    return true;
  }
}
