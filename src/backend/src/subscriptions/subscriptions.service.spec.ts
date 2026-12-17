import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { SubscriptionsService } from './subscriptions.service.js';
import { SUBSCRIPTION_REPOSITORY, } from './repositories/subscription-repository.interface.js';
import type { ISubscriptionRepository, } from './repositories/subscription-repository.interface.js';

describe('SubscriptionsService', () => {
  let service: SubscriptionsService;
  const repositoryMock = {
    findMembershipRole: vi.fn<ISubscriptionRepository['findMembershipRole']>(),

    findLatestByWorkspaceId: vi.fn<ISubscriptionRepository['findLatestByWorkspaceId']>(),
  };

  const workspaceId = 'workspace-01';
  const userId = 'user-01';
  const subscription = {
    workspaceId,
    planId: 'free-plan',
    status: 'active',
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        SubscriptionsService,
        {
          provide: SUBSCRIPTION_REPOSITORY,
          useValue: repositoryMock,
        },
      ],
    }).compile();

    service = module.get(SubscriptionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it.each(['Owner', 'Admin', 'Member'])(
    'BR-TODO: %s can view subscription',
    async (role) => {
      repositoryMock.findMembershipRole.mockResolvedValue(role);

      repositoryMock.findLatestByWorkspaceId.mockResolvedValue(subscription);

      expect(
        await service.findCurrent(workspaceId, userId),
      ).toEqual(subscription);

      expect(
        repositoryMock.findMembershipRole,
      ).toHaveBeenCalledWith(workspaceId, userId);
    },
  );

  it('BR-TODO: rejects unauthenticated user', async () => {
    await expect(
      service.findCurrent(workspaceId, undefined),
    ).rejects.toMatchObject({
      status: 401,
    });

    expect(
      repositoryMock.findMembershipRole,
    ).not.toHaveBeenCalled();
  });

  it('BR-TODO: prevents cross-workspace access', async () => {
    repositoryMock.findMembershipRole.mockResolvedValue(null);
    await expect(
      service.findCurrent(workspaceId, userId),
    ).rejects.toMatchObject({
      status: 403,
    });

    expect(
      repositoryMock.findLatestByWorkspaceId,
    ).not.toHaveBeenCalled();
  });

  it('BR-TODO: rejects an invalid role', async () => {
    repositoryMock.findMembershipRole.mockResolvedValue('Guest');
    await expect(
      service.findCurrent(workspaceId, userId),
    ).rejects.toMatchObject({
      status: 403,
    });
  });

  it('returns 404 when subscription does not exist', async () => {
    repositoryMock.findMembershipRole.mockResolvedValue('Owner');
    repositoryMock.findLatestByWorkspaceId.mockResolvedValue(null);

    await expect(
      service.findCurrent(workspaceId, userId),
    ).rejects.toMatchObject({
      status: 404,
    });
  });
});
