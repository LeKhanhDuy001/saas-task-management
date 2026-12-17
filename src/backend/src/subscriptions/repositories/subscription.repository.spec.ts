import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SubscriptionRepository } from './subscription.repository.js';

describe('SubscriptionRepository', () => {
  let repository: SubscriptionRepository;
  const prismaMock = {
    workspaceMember: {
      findUnique: vi.fn(),
    },

    subscription: {
      findFirst: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module = await Test.createTestingModule({
      providers: [
        SubscriptionRepository,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    repository = module.get(
      SubscriptionRepository,
    );
  });

  it('should find membership role', async () => {
    prismaMock.workspaceMember.findUnique
      .mockResolvedValue({
        role: {
          name: 'Owner',
        },
      });

    expect(
      await repository.findMembershipRole(
        'workspace-01',
        'user-01',
      ),
    ).toBe('Owner');

    expect(
      prismaMock.workspaceMember.findUnique,
    ).toHaveBeenCalledWith({
      where: {
        workspaceId_userId: {
          workspaceId: 'workspace-01',
          userId: 'user-01',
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
  });

  it('should return null for a non-member', async () => {
    prismaMock.workspaceMember.findUnique.mockResolvedValue(null);

    expect(
      await repository.findMembershipRole(
        'workspace-01',
        'user-02',
      ),
    ).toBeNull();
  });

  it('should scope subscription by workspace', async () => {
    prismaMock.subscription.findFirst.mockResolvedValue(null);

    await repository.findLatestByWorkspaceId('workspace-01');

    expect(
      prismaMock.subscription.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        workspaceId: 'workspace-01',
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
  });
});
