import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { StripeService } from '../../../stripe/stripe.service.js';
import { SubscriptionUpdatedService,} from './subscription-updated.service.js';
import { SUBSCRIPTION_UPDATED_REPOSITORY, } from './subscription-updated.constants.js';
import type { LocalSubscriptionSnapshot, } from './subscription-updated-repository.interface.js';

describe('SubscriptionUpdatedService', () => {
  let service: SubscriptionUpdatedService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = {
    findPendingEvents: vi.fn(),
    findLocalSubscription: vi.fn(),
    processUpdate: vi.fn(),
    ignoreEvent: vi.fn(),
  };
  const stripeMock = {retrieveSubscription: vi.fn(),};
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const localSnapshot: LocalSubscriptionSnapshot = {
    id: 'subscription-pro',
    workspaceId,
    planId,
    stripeSubscriptionId: 'sub_test_123',
    status: 'active',
    currentPeriodEnd: new Date(Date.now() + 86400000),
    cancelAtPeriodEnd: false,
    updatedAt: new Date(),
    workspace: {stripeCustomerId: 'cus_test_123',},
    plan: {stripePriceId: 'price_test_pro',},
  };
  const mockEvent = {
    id: 'event-1',
    providerEventId: 'evt_test_123',
    eventType: 'customer.subscription.updated',
    payload: {
      livemode: false,
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 'sub_test_123',
        },
      },
    },
  };
  const mockSubscription = {
    id: 'sub_test_123',
    object: 'subscription',
    livemode: false,
    status: 'active',
    customer: 'cus_test_123',
    cancel_at_period_end: true,
    metadata: {
      workspaceId,
      planId,
    },
    items: {
      has_more: false,
      data: [
        {
          quantity: 1,
          price: {
            id: 'price_test_pro',
          },
        },
      ],
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    repositoryMock.findPendingEvents
      .mockResolvedValue([
        structuredClone(mockEvent),
      ]);
    repositoryMock.findLocalSubscription
      .mockResolvedValue(
        structuredClone(localSnapshot),
      );
    repositoryMock.processUpdate.mockResolvedValue(true);
    repositoryMock.ignoreEvent.mockResolvedValue(true);
    stripeMock.retrieveSubscription
      .mockResolvedValue(
        structuredClone(mockSubscription),
      );

    moduleRef =
      await Test.createTestingModule({
        providers: [
          SubscriptionUpdatedService,
          {
            provide: SUBSCRIPTION_UPDATED_REPOSITORY,
            useValue: repositoryMock,
          },
          {
            provide: StripeService,
            useValue: stripeMock,
          },
        ],
      }).compile();

    service = moduleRef.get(SubscriptionUpdatedService,);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should synchronize cancellation at period end', async () => {
    const result = await service.processPendingEvents();
    expect(
      repositoryMock.processUpdate,
    ).toHaveBeenCalledWith(
      'event-1',
      {
        snapshot: localSnapshot,
        status: 'active',
        cancelAtPeriodEnd: true,
      },
    );
    expect(result.processed).toBe(1);
  });

  // TEST 2
  it('should synchronize removal of scheduled cancellation', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        cancel_at_period_end: false,
      });

    const result = await service.processPendingEvents();

    expect(
      repositoryMock.processUpdate,
    ).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        status: 'active',
        cancelAtPeriodEnd: false,
      }),
    );

    expect(result.processed).toBe(1);
  });

  // TEST 3
  it('should synchronize past due subscriptions', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        status: 'past_due',
      });

    const result = await service.processPendingEvents();

    expect(
      repositoryMock.processUpdate,
    ).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        status: 'past_due',
      }),
    );
    expect(result.processed).toBe(1);
  });

  // TEST 4
  it('should synchronize unpaid subscriptions', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        status: 'unpaid',
      });

    const result = await service.processPendingEvents();

    expect(
      repositoryMock.processUpdate,
    ).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        status: 'unpaid',
      }),
    );

    expect(result.processed).toBe(1);
  });

  // TEST 5 AND TEST 6
  it.each(['past_due', 'unpaid'])(
    'should not restore %s without a paid invoice',
    async (status) => {
      repositoryMock.findLocalSubscription
        .mockResolvedValue({
          ...localSnapshot,
          status,
        });

      const result = await service.processPendingEvents();

      expect(
        repositoryMock.processUpdate,
      ).toHaveBeenCalledWith(
        'event-1',
        expect.objectContaining({
          status,
        }),
      );

      expect(result.processed).toBe(1);
    },
  );

  // TEST 7
  it('should wait for initial subscription activation', async () => {
    repositoryMock.findLocalSubscription.mockResolvedValue(null);

    const result = await service.processPendingEvents();

    expect(result.failed).toBe(1);

    expect(repositoryMock.processUpdate,).not.toHaveBeenCalled();

    expect(repositoryMock.ignoreEvent,).not.toHaveBeenCalled();
  });

  // TEST 8
  it('should ignore unrelated Stripe subscriptions', async () => {
    repositoryMock.findLocalSubscription.mockResolvedValue(null);

    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        metadata: {},
      });

    const result = await service.processPendingEvents();
    expect(result.ignored).toBe(1);
    expect(repositoryMock.processUpdate,).not.toHaveBeenCalled();
  });

  // TEST 9
  it('should defer canceled subscriptions to cancellation handler', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        status: 'canceled',
      });

    const result = await service.processPendingEvents();
    expect(result.ignored).toBe(1);
    expect(repositoryMock.processUpdate,).not.toHaveBeenCalled();
  });

  // TEST 10
  it('should reject subscription price mismatch', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        items: {
          has_more: false,
          data: [
            {
              quantity: 1,
              price: {
                id: 'price_incorrect',
              },
            },
          ],
        },
      });

    const result = await service.processPendingEvents();
    expect(result.failed).toBe(1);

    expect(
      repositoryMock.processUpdate,
    ).not.toHaveBeenCalled();
  });

  // TEST 11
  it('should reject subscription customer mismatch', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        customer: 'cus_incorrect',
      });

    const result = await service.processPendingEvents();

    expect(result.failed).toBe(1);

    expect(repositoryMock.processUpdate,).not.toHaveBeenCalled();
  });

  // TEST 12
  it('should ignore incomplete initial subscriptions', async () => {
    repositoryMock.findLocalSubscription.mockResolvedValue(null);
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        status: 'incomplete',
      });

    const result = await service.processPendingEvents();

    expect(result.ignored).toBe(1);

    expect(repositoryMock.processUpdate,).not.toHaveBeenCalled();
  });

  // TEST 13
  it('should not reactivate a canceled local subscription', async () => {
    repositoryMock.findLocalSubscription
      .mockResolvedValue({
        ...localSnapshot,
        status: 'canceled',
      });

    const result = await service.processPendingEvents();
    expect(result.ignored).toBe(1);
    expect(repositoryMock.processUpdate,).not.toHaveBeenCalled();
  });
});