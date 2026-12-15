import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedUser } from './authenticated-user.js';
import {
  WORKSPACE_ROLES_KEY,
  type WorkspaceRole,
} from './workspace-roles.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class WorkspaceRoleGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  // BR13-BR14, BR18-BR19, BR57: roles are resolved from this user's workspace membership.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowedRoles = this.reflector.getAllAndOverride<WorkspaceRole[]>(
      WORKSPACE_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!allowedRoles?.length) return true;

    const request = context.switchToHttp().getRequest<{
      params: { workspaceId?: string };
      user: AuthenticatedUser;
    }>();
    const workspaceId = request.params.workspaceId;
    const membership = workspaceId
      ? await this.prisma.workspaceMember.findUnique({
          where: {
            workspaceId_userId: { workspaceId, userId: request.user.id },
          },
          include: { role: { select: { name: true } } },
        })
      : null;
    const role = membership?.role.name.toUpperCase() as WorkspaceRole | undefined;
    if (!role || !allowedRoles.includes(role)) {
      throw new ForbiddenException('Insufficient Workspace role');
    }
    return true;
  }
}
