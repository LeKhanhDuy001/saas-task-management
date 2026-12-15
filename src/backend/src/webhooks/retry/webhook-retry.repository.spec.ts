import { Test } from '@nestjs/testing';

import type {
  TestingModule,
} from '@nestjs/testing';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  PrismaService,
} from '../../prisma/prisma.service.js';

import {
  WebhookRetryRepository,
} from './webhook-retry.repository.js';

import {
  buildRetryEligibility,
} from './webhook-retry.constants.js';

import type {
  WebhookFailureUpdate,
} from './webhook-retry-repository.interface.js';

describe('WebhookRetryRepository', () => {
  let repository: WebhookRetryRepository;

  let moduleRef: TestingModule | undefined;

  const now =
    new Date('2026-12-15T08:00:00.000Z');

  const prismaMock = {
    webhookEvent: {
      updateMany: vi.fn(),
    },
  };

  const data: WebhookFailureUpdate = {
    eventId: 'event-1',

    expectedAttemptCount: 0,

    lastAttemptAt: now,

    nextRetryAt:
      new Date(now.getTime() + 30_000),

    status: 'received',

    errorMessage:
      'webhook_processing_failed',
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    prismaMock.webhookEvent.updateMany
      .mockResolvedValue({
        count: 1,
      });

    moduleRef =
      await Test.createTestingModule({
        providers: [
          WebhookRetryRepository,

          {
            provide: PrismaService,
            useValue: prismaMock,
          },
        ],
      }).compile();

    repository = moduleRef.get(
      WebhookRetryRepository,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();

    moduleRef = undefined;
  });

  // TEST 1
  it('should build retry eligibility conditions', () => {
    expect(
      buildRetryEligibility(now),
    ).toEqual({
      status: 'received',

      attemptCount: {
        lt: 8,
      },

      OR: [
        {
          nextRetryAt: null,
        },

        {
          nextRetryAt: {
            lte: now,
          },
        },
      ],
    });
  });

  // TEST 2
  it('should save failure using optimistic concurrency control', async () => {
    const result =
      await repository.saveFailure(data);

    expect(
      prismaMock.webhookEvent.updateMany,
    ).toHaveBeenCalledWith({
      where: {
        id: 'event-1',

        status: 'received',

        attemptCount: {
          equals: 0,

          lt: 8,
        },

        OR: [
          {
            nextRetryAt: null,
          },

          {
            nextRetryAt: {
              lte: now,
            },
          },
        ],
      },

      data: {
        attemptCount: {
          increment: 1,
        },

        lastAttemptAt: now,

        nextRetryAt: data.nextRetryAt,

        status: 'received',

        errorMessage:
          'webhook_processing_failed',
      },
    });

    expect(result).toBe(true);
  });

  // TEST 3
  it('should mark exhausted events as failed', async () => {
    const result =
      await repository.saveFailure({
        ...data,

        expectedAttemptCount: 7,

        status: 'failed',

        nextRetryAt: null,

        errorMessage:
          'retry_limit_reached',
      });

    expect(
      prismaMock.webhookEvent.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          attemptCount: {
            equals: 7,
            lt: 8,
          },
        }),

        data: expect.objectContaining({
          attemptCount: {
            increment: 1,
          },

          status: 'failed',

          nextRetryAt: null,
        }),
      }),
    );

    expect(result).toBe(true);
  });

  // TEST 4
  it('should return false when the event is no longer eligible', async () => {
    prismaMock.webhookEvent.updateMany
      .mockResolvedValue({
        count: 0,
      });

    const result =
      await repository.saveFailure(data);

    expect(result).toBe(false);
  });

  // TEST 5
  it('should propagate database failures', async () => {
    prismaMock.webhookEvent.updateMany
      .mockRejectedValue(
        new Error('Database unavailable'),
      );

    await expect(
      repository.saveFailure(data),
    ).rejects.toThrow(
      'Database unavailable',
    );
  });
});