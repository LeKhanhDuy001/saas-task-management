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
import { PrismaService } from '../../../prisma/prisma.service.js';
import { SubscriptionUpdatedRepository, } from './subscription-updated.repository.js';
import type {
  LocalSubscriptionSnapshot,
  SubscriptionUpdatedData,
} from './subscription-updated-repository.interface.js';

describe('SubscriptionUpdatedRepository', () => {
  let repository: SubscriptionUpdatedRepository;
  let moduleRef: TestingModule | undefined;
  const txMock = {
    webhookEvent: {
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    subscription: {
      updateMany: vi.fn(),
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

  const snapshot: LocalSubscriptionSnapshot = {
    id: 'subscription-pro',
    workspaceId: 'workspace-1',
    planId: 'plan-pro',
    stripeSubscriptionId: 'sub_test_123',
    status: 'active',
    currentPeriodEnd: new Date(Date.now() + 86400000),
    cancelAtPeriodEnd: false,
    updatedAt: new Date(),
    workspace: {
      stripeCustomerId: 'cus_test_123',
    },
    plan: {
      stripePriceId: 'price_test_pro',
    },
  };

  const data: SubscriptionUpdatedData = {
    snapshot,
    status: 'past_due',
    cancelAtPeriodEnd: true,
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

    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.subscription.updateMany.mockResolvedValue({ count: 1 });

    moduleRef =
      await Test.createTestingModule({
        providers: [
          SubscriptionUpdatedRepository,
          {
            provide: PrismaService,
            useValue: prismaMock,
          },
        ],
      }).compile();
    repository = moduleRef.get(
      SubscriptionUpdatedRepository,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should find pending subscription updated events', async () => {
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);
    await repository.findPendingEvents(20);
    expect(
      prismaMock.webhookEvent.findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'received',
          eventType: 'customer.subscription.updated',
        },

        take: 20,
      }),
    );
  });

  // TEST 2
  it('should retrieve the local subscription snapshot', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(snapshot);
    const result = await repository.findLocalSubscription('sub_test_123');

    expect(
      prismaMock.subscription.findUnique,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          stripeSubscriptionId:
            'sub_test_123',
        },
      }),
    );

    expect(result).toEqual(snapshot);
  });

  // TEST 3
  it('should synchronize subscription without changing its paid period', async () => {
    const result =
      await repository.processUpdate(
        'event-1',
        data,
      );

    expect(prismaMock.$transaction,).toHaveBeenCalledTimes(1);
    expect(
      txMock.subscription.updateMany,
    ).toHaveBeenCalledWith({
      where: {
        id: snapshot.id,
        workspaceId: snapshot.workspaceId,
        planId: snapshot.planId,
        stripeSubscriptionId: snapshot.stripeSubscriptionId,
        status: snapshot.status,
        updatedAt: snapshot.updatedAt,
        currentPeriodEnd: snapshot.currentPeriodEnd,
        cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
      },
      data: {
        status: 'past_due',
        cancelAtPeriodEnd: true,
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
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 0 });
    const result =
      await repository.processUpdate(
        'event-1',
        data,
      );

    expect(result).toBe(false);

    expect(txMock.subscription.updateMany,).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject concurrent subscription changes', async () => {
    txMock.subscription.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repository.processUpdate(
        'event-1',
        data,
      ),
    ).rejects.toThrow(
      'Subscription changed during synchronization',
    );

    expect(txMock.webhookEvent.update,).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should ignore unrelated subscription events', async () => {
    prismaMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });

    const result = await repository.ignoreEvent('event-1');

    expect(
      prismaMock.webhookEvent.updateMany,
    ).toHaveBeenCalledWith({
      where: {
        id: 'event-1',
        status: 'received',
        eventType: 'customer.subscription.updated',
      },

      data: {
        status: 'ignored',
        processedAt: expect.any(Date),
        errorMessage: null,
      },
    });

    expect(result).toBe(true);
  });
});