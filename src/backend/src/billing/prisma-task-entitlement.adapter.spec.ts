import { InternalServerErrorException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

import { PrismaEntitlementAdapter } from './prisma-entitlement.adapter.js';

describe('PrismaEntitlementAdapter task limits', () => {
  const workspaceId = 'workspace-test';

  function setup() {
    const findMany = vi.fn();
    const findFirst = vi.fn();

    const transaction = {
      subscription: {
        findMany,
        findFirst,
      },
    } as unknown as Pick<
      Prisma.TransactionClient,
      'subscription'
    >;

    const adapter = new PrismaEntitlementAdapter(
      transaction as unknown as PrismaService,
    );

    return {
      adapter,
      transaction,
      findMany,
      findFirst,
    };
  }

  it('returns effective Pro board and storage limits', async () => {
    const {
      adapter,
      transaction,
      findMany,
      findFirst,
    } = setup();

    findMany.mockResolvedValue([
      {
        plan: {
          maxBoards: 50,
          maxStorageMb: 10240,
        },
      },
    ]);

    await expect(
      adapter.getTaskLimits(workspaceId, transaction),
    ).resolves.toEqual({
      maxBoards: 50,
      maxStorageMb: 10240,
    });

    expect(findFirst).not.toHaveBeenCalled();

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId,
          status: {
            in: ['active', 'past_due'],
          },
          currentPeriodStart: {
            lte: expect.any(Date),
          },
          currentPeriodEnd: {
            gt: expect.any(Date),
          },
        }),
        take: 2,
      }),
    );
  });

  it('falls back to Free when no effective Pro exists', async () => {
    const {
      adapter,
      findMany,
      findFirst,
    } = setup();

    findMany.mockResolvedValue([]);

    findFirst.mockResolvedValue({
      plan: {
        maxBoards: 3,
        maxStorageMb: 100,
      },
    });

    await expect(
      adapter.getTaskLimits(workspaceId),
    ).resolves.toEqual({
      maxBoards: 3,
      maxStorageMb: 100,
    });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId,
          stripeSubscriptionId: null,
          plan: expect.objectContaining({
            name: 'Free',
            price: 0,
            isActive: true,
          }),
        }),
      }),
    );
  });

  it('rejects multiple effective paid subscriptions', async () => {
    const { adapter, findMany } = setup();

    const subscription = {
      plan: {
        maxBoards: 50,
        maxStorageMb: 10240,
      },
    };

    findMany.mockResolvedValue([
      subscription,
      subscription,
    ]);

    await expect(
      adapter.getTaskLimits(workspaceId),
    ).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('rejects a workspace without a valid plan', async () => {
    const {
      adapter,
      findMany,
      findFirst,
    } = setup();

    findMany.mockResolvedValue([]);
    findFirst.mockResolvedValue(null);

    await expect(
      adapter.getTaskLimits(workspaceId),
    ).rejects.toThrow(
      'Workspace has no valid free plan configuration',
    );
  });
});
