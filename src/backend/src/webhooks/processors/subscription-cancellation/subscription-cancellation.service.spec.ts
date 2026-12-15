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

import { StripeService } from
  '../../../stripe/stripe.service.js';

import {
  SubscriptionCancellationService,
} from './subscription-cancellation.service.js';

import {
  SUBSCRIPTION_CANCELLATION_REPOSITORY,
} from './subscription-cancellation.constants.js';

describe('SubscriptionCancellationService', () => {
  let service: SubscriptionCancellationService;

  let moduleRef: TestingModule | undefined;

  const repositoryMock = {
    findPendingEvents: vi.fn(),

    hasLocalSubscription: vi.fn(),

    processCancellation: vi.fn(),

    ignoreEvent: vi.fn(),
  };

  const stripeMock = {
    retrieveSubscription: vi.fn(),
  };

  const workspaceId =
    '11111111-1111-4111-8111-111111111111';

  const planId =
    '22222222-2222-4222-8222-222222222222';

  const mockSubscription = {
    id: 'sub_test_123',

    object: 'subscription',

    livemode: false,

    status: 'canceled',

    customer: 'cus_test_123',

    metadata: {
      workspaceId,
      planId,
    },
  };

  const mockEvent = {
    id: 'event-1',

    providerEventId: 'evt_test_123',

    eventType:
      'customer.subscription.deleted',

    payload: {
      livemode: false,

      type:
        'customer.subscription.deleted',

      data: {
        object: mockSubscription,
      },
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    repositoryMock.findPendingEvents
      .mockResolvedValue([
        structuredClone(mockEvent),
      ]);

    repositoryMock.hasLocalSubscription
      .mockResolvedValue(false);

    repositoryMock.processCancellation
      .mockResolvedValue(true);

    repositoryMock.ignoreEvent
      .mockResolvedValue(true);

    stripeMock.retrieveSubscription
      .mockResolvedValue(
        structuredClone(mockSubscription),
      );

    moduleRef =
      await Test.createTestingModule({
        providers: [
          SubscriptionCancellationService,

          {
            provide:
              SUBSCRIPTION_CANCELLATION_REPOSITORY,

            useValue: repositoryMock,
          },

          {
            provide: StripeService,

            useValue: stripeMock,
          },
        ],
      }).compile();

    service = moduleRef.get(
      SubscriptionCancellationService,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();

    moduleRef = undefined;
  });

  // TEST 1
  it('should verify and process canceled subscription', async () => {
    const result =
      await service.processPendingEvents();

    expect(
      stripeMock.retrieveSubscription,
    ).toHaveBeenCalledWith(
      'sub_test_123',
    );

    expect(
      repositoryMock.processCancellation,
    ).toHaveBeenCalledWith(
      'event-1',

      {
        workspaceId,

        planId,

        stripeCustomerId:
          'cus_test_123',

        stripeSubscriptionId:
          'sub_test_123',
      },
    );

    expect(result.processed).toBe(1);

    expect(result.failed).toBe(0);
  });

  // TEST 2
  it('should reject subscriptions that are still active', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,

        status: 'active',

        cancel_at_period_end: true,
      });

    const result =
      await service.processPendingEvents();

    expect(result.failed).toBe(1);

    expect(
      repositoryMock.processCancellation,
    ).not.toHaveBeenCalled();
  });

  // TEST 3
  it('should ignore unrelated subscriptions', async () => {
    repositoryMock.findPendingEvents
      .mockResolvedValue([
        {
          ...mockEvent,

          payload: {
            ...mockEvent.payload,

            data: {
              object: {
                ...mockSubscription,

                metadata: {},
              },
            },
          },
        },
      ]);

    const result =
      await service.processPendingEvents();

    expect(result.ignored).toBe(1);

    expect(
      repositoryMock.ignoreEvent,
    ).toHaveBeenCalledWith(
      'event-1',
    );

    expect(
      repositoryMock.processCancellation,
    ).not.toHaveBeenCalled();
  });

  // TEST 4
  it('should reject missing metadata for known subscriptions', async () => {
    repositoryMock.findPendingEvents
      .mockResolvedValue([
        {
          ...mockEvent,

          payload: {
            ...mockEvent.payload,

            data: {
              object: {
                ...mockSubscription,

                metadata: {},
              },
            },
          },
        },
      ]);

    repositoryMock.hasLocalSubscription
      .mockResolvedValue(true);

    const result =
      await service.processPendingEvents();

    expect(result.failed).toBe(1);

    expect(
      repositoryMock.ignoreEvent,
    ).not.toHaveBeenCalled();

    expect(
      repositoryMock.processCancellation,
    ).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject live mode events', async () => {
    repositoryMock.findPendingEvents
      .mockResolvedValue([
        {
          ...mockEvent,

          payload: {
            ...mockEvent.payload,

            livemode: true,
          },
        },
      ]);

    const result =
      await service.processPendingEvents();

    expect(result.failed).toBe(1);

    expect(
      stripeMock.retrieveSubscription,
    ).not.toHaveBeenCalled();

    expect(
      repositoryMock.processCancellation,
    ).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should reject mismatched Stripe customers', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,

        customer: 'cus_incorrect',
      });

    const result =
      await service.processPendingEvents();

    expect(result.failed).toBe(1);

    expect(
      repositoryMock.processCancellation,
    ).not.toHaveBeenCalled();
  });

  // TEST 7
  it('should process expired incomplete subscriptions', async () => {
    const subscription = {
      ...mockSubscription,

      status: 'incomplete_expired',
    };

    repositoryMock.findPendingEvents
      .mockResolvedValue([
        {
          ...mockEvent,

          payload: {
            ...mockEvent.payload,

            data: {
              object: subscription,
            },
          },
        },
      ]);

    stripeMock.retrieveSubscription
      .mockResolvedValue(subscription);

    const result =
      await service.processPendingEvents();

    expect(result.processed).toBe(1);

    expect(
      repositoryMock.processCancellation,
    ).toHaveBeenCalledTimes(1);
  });
});