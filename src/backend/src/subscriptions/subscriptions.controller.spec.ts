import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { SubscriptionsController } from './subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions.service.js';
import { SubscriptionAuthPendingGuard, } from './guards/subscription-auth-pending.guard.js';

describe('SubscriptionsController', () => {
  let controller: SubscriptionsController;
  const serviceMock = {
    findCurrent:
      vi.fn<SubscriptionsService['findCurrent']>(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module = await Test.createTestingModule({
      controllers: [
        SubscriptionsController,
      ],
      providers: [
        SubscriptionAuthPendingGuard,
        {
          provide: SubscriptionsService,
          useValue: serviceMock,
        },
      ],
    }).compile();

    controller = module.get(SubscriptionsController,);
  });

  it('should be defined', () => { expect(controller).toBeDefined(); });

  it('should forward workspace and user IDs', async () => {
    const data = {
      workspaceId: 'workspace-01',
      planId: 'free-plan',
      status: 'active',
    };

    serviceMock.findCurrent.mockResolvedValue(data);

    expect(
      await controller.findCurrent(
        'workspace-01',
        {
          id: 'user-01',
          email: 'test@example.com',
          isVerified: true,
        },
      ),
    ).toEqual(data);

    expect(
      serviceMock.findCurrent,
    ).toHaveBeenCalledWith(
      'workspace-01',
      'user-01',
    );
  });

  it('should deny access while auth is pending', () => {
    const guard = new SubscriptionAuthPendingGuard();
    expect(() => guard.canActivate()).toThrow();
  });
});
