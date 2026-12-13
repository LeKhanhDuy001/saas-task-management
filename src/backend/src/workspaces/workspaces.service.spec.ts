import { ConflictException } from '@nestjs/common';
import { WorkspacesService } from './workspaces.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AuthMailerService } from '../auth/auth-mailer.service.js';
import type { EntitlementPort } from '../billing/entitlement.port.js';

describe('WorkspacesService', () => {
  it('filters the workspace list by the authenticated user membership', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        workspace: { id: 'workspace-a', name: 'Alpha' },
        role: { name: 'Owner' },
      },
    ]);
    const service = new WorkspacesService(
      { workspaceMember: { findMany } } as unknown as PrismaService,
      {} as AuthMailerService,
      {} as EntitlementPort,
    );

    const items = await service.list({
      id: 'user-a',
      email: 'a@example.com',
      isVerified: true,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-a' } }),
    );
    expect(items).toEqual([
      { id: 'workspace-a', name: 'Alpha', role: 'OWNER' },
    ]);
  });

  it('rejects invitation acceptance when the locked workspace is at its plan limit', async () => {
    const invitation = {
      id: 'invitation-id',
      workspaceId: 'workspace-id',
      email: 'invitee@example.com',
      roleId: 'member-role',
      role: { name: 'Member' },
      workspace: { id: 'workspace-id' },
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null,
    };
    const tx = {
      $queryRaw: vi.fn(),
      workspaceInvitation: {
        findUnique: vi.fn().mockResolvedValue(invitation),
        updateMany: vi.fn(),
      },
      workspaceMember: {
        findUnique: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(3),
        create: vi.fn(),
      },
    };
    const entitlements = { getMemberLimit: vi.fn().mockResolvedValue(3) };
    const prisma = {
      workspaceInvitation: { findUnique: vi.fn().mockResolvedValue(invitation) },
      user: {
        findUnique: vi.fn().mockResolvedValue({
          email: 'Invitee@Example.com',
          isVerified: true,
        }),
      },
      $transaction: vi.fn((callback) => callback(tx)),
    };
    const service = new WorkspacesService(
      prisma as unknown as PrismaService,
      {} as AuthMailerService,
      entitlements,
    );

    await expect(
      service.acceptInvitation(
        { id: 'user-id', email: 'invitee@example.com', isVerified: true },
        'b'.repeat(64),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.workspaceInvitation.updateMany).not.toHaveBeenCalled();
    expect(tx.workspaceMember.create).not.toHaveBeenCalled();
  });
});
