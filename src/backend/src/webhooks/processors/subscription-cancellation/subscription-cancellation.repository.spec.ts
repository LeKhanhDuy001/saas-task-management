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

import { PrismaService } from
  '../../../prisma/prisma.service.js';

import {
  SubscriptionCancellationRepository,
} from './subscription-cancellation.repository.js';

import type {
  SubscriptionCancellationData,
} from './subscription-cancellation-repository.interface.js';

describe('SubscriptionCancellationRepository', () => {
  let repository: SubscriptionCancellationRepository;

  let moduleRef: TestingModule | undefined;

  const txMock = {
    webhookEvent: {
      updateMany: vi.fn(),
      update: vi.fn(),
    },

    workspace: {
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },

    subscription: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },

    plan: {
      findUnique: vi.fn(),
    },
  };

  const prismaMock = {
    $transaction: vi.fn(),

    webhookEvent: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },

    subscription: {
      findUnique: vi.fn(),
    },
  };

  const data: SubscriptionCancellationData = {
    workspaceId: 'workspace-1',

    planId: 'plan-pro',

    stripeCustomerId: 'cus_test_123',

    stripeSubscriptionId: 'sub_test_123',
  };

  const mockSubscription = {
    id: 'subscription-pro',

    workspaceId: data.workspaceId,

    planId: data.planId,

    stripeSubscriptionId:
      data.stripeSubscriptionId,

    status: 'active',
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    prismaMock.$transaction.mockImplementation(
      async (
        callback: (
          tx: typeof txMock,
        ) => Promise<unknown>,
      ) => callback(txMock),
    );

    txMock.webhookEvent.updateMany
      .mockResolvedValue({ count: 1 });

    txMock.workspace.updateMany
      .mockResolvedValue({ count: 1 });

    txMock.workspace.findUnique
      .mockResolvedValue({
        stripeCustomerId:
          data.stripeCustomerId,
      });

    txMock.subscription.findUnique
      .mockResolvedValue(mockSubscription);

    txMock.subscription.updateMany
      .mockResolvedValue({ count: 1 });

    txMock.subscription.findFirst
      .mockResolvedValue(null);

    txMock.plan.findUnique
      .mockResolvedValue({
        id: 'plan-free',

        name: 'Free',

        price: '0',

        stripePriceId: null,

        isActive: true,
      });

    txMock.subscription.create
      .mockResolvedValue({
        id: 'subscription-free',
      });

    moduleRef =
      await Test.createTestingModule({
        providers: [
          SubscriptionCancellationRepository,

          {
            provide: PrismaService,

            useValue: prismaMock,
          },
        ],
      }).compile();

    repository = moduleRef.get(
      SubscriptionCancellationRepository,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();

    moduleRef = undefined;
  });

  // TEST 1
  it('should find pending cancellation events', async () => {
    prismaMock.webhookEvent.findMany
      .mockResolvedValue([]);

    await repository.findPendingEvents(20);

    expect(
      prismaMock.webhookEvent.findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'received',

          eventType:
            'customer.subscription.deleted',
        },

        take: 20,
      }),
    );
  });

  // TEST 2
  it('should detect an existing local subscription', async () => {
    prismaMock.subscription.findUnique
      .mockResolvedValue({
        id: 'subscription-pro',
      });

    expect(
      await repository.hasLocalSubscription(
        'sub_test_123',
      ),
    ).toBe(true);
  });

  // TEST 3
  it('should cancel Pro and create Free inside transaction', async () => {
    const result =
      await repository.processCancellation(
        'event-1',
        data,
      );

    expect(
      prismaMock.$transaction,
    ).toHaveBeenCalledTimes(1);

    expect(
      txMock.subscription.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'subscription-pro',

          stripeSubscriptionId:
            data.stripeSubscriptionId,
        }),

        data: {
          status: 'canceled',

          cancelAtPeriodEnd: false,
        },
      }),
    );

    expect(
      txMock.subscription.create,
    ).toHaveBeenCalledWith({
      data: {
        workspaceId: data.workspaceId,

        planId: 'plan-free',

        status: 'active',

        stripeSubscriptionId: null,

        currentPeriodStart:
          expect.any(Date),

        currentPeriodEnd: null,

        cancelAtPeriodEnd: false,
      },
    });

    expect(
      txMock.webhookEvent.update,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'processed',
        }),
      }),
    );

    expect(result).toBe(true);
  });

  // TEST 4
  it('should skip already claimed events', async () => {
    txMock.webhookEvent.updateMany
      .mockResolvedValue({ count: 0 });

    const result =
      await repository.processCancellation(
        'event-1',
        data,
      );

    expect(result).toBe(false);

    expect(
      txMock.subscription.updateMany,
    ).not.toHaveBeenCalled();

    expect(
      txMock.subscription.create,
    ).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should record cancellation before initial activation', async () => {
    txMock.subscription.findUnique
      .mockResolvedValue(null);

    const result =
      await repository.processCancellation(
        'event-1',
        data,
      );

    expect(
      txMock.subscription.create,
    ).not.toHaveBeenCalled();

    expect(
      txMock.subscription.updateMany,
    ).not.toHaveBeenCalled();

    expect(
      txMock.webhookEvent.update,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'processed',
        }),
      }),
    );

    expect(result).toBe(true);
  });

  // TEST 6 AND TEST 7
  it.each([
    {
      id: 'existing-free',

      status: 'active',

      stripeSubscriptionId: null,
    },

    {
      id: 'new-pro',

      status: 'active',

      stripeSubscriptionId: 'sub_new',
    },
  ])(
    'should preserve another subscription: $id',
    async (otherSubscription) => {
      txMock.subscription.findFirst
        .mockResolvedValue(otherSubscription);

      const result =
        await repository.processCancellation(
          'event-1',
          data,
        );

      expect(
        txMock.subscription.create,
      ).not.toHaveBeenCalled();

      expect(
        txMock.subscription.updateMany,
      ).toHaveBeenCalledTimes(1);

      expect(
        txMock.subscription.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'subscription-pro',
          }),
        }),
      );

      expect(result).toBe(true);
    },
  );

  // TEST 8
  it('should reject cancellation when Free plan is unavailable', async () => {
    txMock.plan.findUnique
      .mockResolvedValue(null);

    await expect(
      repository.processCancellation(
        'event-1',
        data,
      ),
    ).rejects.toThrow(
      'Active free plan not found',
    );

    expect(
      txMock.subscription.create,
    ).not.toHaveBeenCalled();

    expect(
      txMock.webhookEvent.update,
    ).not.toHaveBeenCalled();
  });

  // TEST 9
  it('should reject subscription ownership mismatch', async () => {
    txMock.subscription.findUnique
      .mockResolvedValue({
        ...mockSubscription,

        workspaceId: 'another-workspace',
      });

    await expect(
      repository.processCancellation(
        'event-1',
        data,
      ),
    ).rejects.toThrow(
      'Cancellation subscription ownership mismatch',
    );

    expect(
      txMock.subscription.updateMany,
    ).not.toHaveBeenCalled();

    expect(
      txMock.subscription.create,
    ).not.toHaveBeenCalled();
  });
});