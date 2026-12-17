import { Test } from '@nestjs/testing';

import type {
  TestingModule,
} from '@nestjs/testing';

import {
  InternalServerErrorException,
} from '@nestjs/common';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import type {
  Prisma,
} from '../generated/prisma/client.js';

import { PrismaService } from
  '../prisma/prisma.service.js';

import {
  PrismaEntitlementAdapter,
} from './prisma-entitlement.adapter.js';

describe('PrismaEntitlementAdapter', () => {
  let adapter: PrismaEntitlementAdapter;

  let moduleRef: TestingModule | undefined;

  const workspaceId = 'workspace-1';

  const now = new Date(
    '2026-12-15T00:00:00.000Z',
  );

  const prismaMock = {
    subscription: {
      findMany: vi.fn(),

      findFirst: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    vi.useFakeTimers();

    vi.setSystemTime(now);

    prismaMock.subscription.findMany
      .mockResolvedValue([]);

    prismaMock.subscription.findFirst
      .mockResolvedValue({
        plan: {
          maxMembers: 3,
        },
      });

    moduleRef =
      await Test.createTestingModule({
        providers: [
          PrismaEntitlementAdapter,

          {
            provide: PrismaService,

            useValue: prismaMock,
          },
        ],
      }).compile();

    adapter = moduleRef.get(
      PrismaEntitlementAdapter,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();

    moduleRef = undefined;

    vi.useRealTimers();
  });

  // TEST 1
  it('should return limits from a valid paid subscription', async () => {
    prismaMock.subscription.findMany
      .mockResolvedValue([
        {
          plan: {
            maxMembers: 30,
          },
        },
      ]);

    const result =
      await adapter.getMemberLimit(
        workspaceId,
      );

    expect(
      prismaMock.subscription.findMany,
    ).toHaveBeenCalledWith({
      where: {
        workspaceId,

        status: {
          in: ['active', 'past_due'],
        },

        stripeSubscriptionId: {
          not: null,
        },

        currentPeriodStart: {
          lte: now,
        },

        currentPeriodEnd: {
          gt: now,
        },

        plan: {
          name: 'Pro',

          billingCycle: 'monthly',

          stripePriceId: {
            not: null,
          },
        },
      },

      select: {
        plan: {
          select: {
            maxMembers: true,
          },
        },
      },

      take: 2,
    });

    expect(
      prismaMock.subscription.findFirst,
    ).not.toHaveBeenCalled();

    expect(result).toBe(30);
  });

  // TEST 2
  it('should return Free limits when no paid subscription is effective', async () => {
    const result =
      await adapter.getMemberLimit(
        workspaceId,
      );

    expect(
      prismaMock.subscription.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        workspaceId,

        stripeSubscriptionId: null,

        plan: {
          name: 'Free',

          billingCycle: 'monthly',

          price: 0,

          isActive: true,

          stripePriceId: null,
        },
      },

      select: {
        plan: {
          select: {
            maxMembers: true,
          },
        },
      },

      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
    });

    expect(result).toBe(3);
  });

  // TEST 3
  it('should reject multiple effective paid subscriptions', async () => {
    prismaMock.subscription.findMany
      .mockResolvedValue([
        {
          plan: {
            maxMembers: 30,
          },
        },

        {
          plan: {
            maxMembers: 30,
          },
        },
      ]);

    await expect(
      adapter.getMemberLimit(workspaceId),
    ).rejects.toThrow(
      'Workspace has multiple effective paid subscriptions',
    );
  });

  // TEST 4
  it('should reject missing Free configuration', async () => {
    prismaMock.subscription.findFirst
      .mockResolvedValue(null);

    await expect(
      adapter.getMemberLimit(workspaceId),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  // TEST 5
  it('should use the supplied transaction client', async () => {
    const transactionMock = {
      subscription: {
        findMany: vi.fn()
          .mockResolvedValue([]),

        findFirst: vi.fn()
          .mockResolvedValue({
            plan: {
              maxMembers: 3,
            },
          }),
      },
    };

    const result =
      await adapter.getMemberLimit(
        workspaceId,

        transactionMock as unknown as Pick<
          Prisma.TransactionClient,
          'subscription'
        >,
      );

    expect(
      transactionMock.subscription.findMany,
    ).toHaveBeenCalledTimes(1);

    expect(
      transactionMock.subscription.findFirst,
    ).toHaveBeenCalledTimes(1);

    expect(
      prismaMock.subscription.findMany,
    ).not.toHaveBeenCalled();

    expect(
      prismaMock.subscription.findFirst,
    ).not.toHaveBeenCalled();

    expect(result).toBe(3);
  });

  // TEST 6
  it('should propagate database errors without granting access', async () => {
    prismaMock.subscription.findMany
      .mockRejectedValue(
        new Error('Database unavailable'),
      );

    await expect(
      adapter.getMemberLimit(workspaceId),
    ).rejects.toThrow(
      'Database unavailable',
    );

    expect(
      prismaMock.subscription.findFirst,
    ).not.toHaveBeenCalled();
  });
});