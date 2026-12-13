import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { WorkspaceMemberGuard } from './workspace-member.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('WorkspaceMemberGuard', () => {
  it('blocks a user who is not a member of the requested tenant', async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const guard = new WorkspaceMemberGuard({
      workspaceMember: { findUnique },
    } as unknown as PrismaService);
    const request = {
      params: { workspaceId: 'workspace-b' },
      user: { id: 'user-from-workspace-a', email: 'member@example.com', isVerified: true },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        workspaceId_userId: {
          workspaceId: 'workspace-b',
          userId: 'user-from-workspace-a',
        },
      },
      select: { id: true },
    });
  });
});
