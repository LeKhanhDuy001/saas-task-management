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
  WebhookRetryService,
} from './webhook-retry.service.js';

import {
  WEBHOOK_RETRY_REPOSITORY,
} from './webhook-retry.constants.js';

describe('WebhookRetryService', () => {
  let service: WebhookRetryService;

  let moduleRef: TestingModule | undefined;

  const now =
    new Date('2026-12-15T08:00:00.000Z');

  const repositoryMock = {
    saveFailure: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    vi.useFakeTimers({
      toFake: ['Date'],
    });

    vi.setSystemTime(now);

    repositoryMock.saveFailure
      .mockResolvedValue(true);

    moduleRef =
      await Test.createTestingModule({
        providers: [
          WebhookRetryService,

          {
            provide:
              WEBHOOK_RETRY_REPOSITORY,

            useValue:
              repositoryMock,
          },
        ],
      }).compile();

    service = moduleRef.get(
      WebhookRetryService,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();

    moduleRef = undefined;

    vi.useRealTimers();
  });

  // TEST 1 - 7
  it.each([
    [0, 30_000],

    [1, 60_000],

    [2, 120_000],

    [3, 240_000],

    [4, 480_000],

    [5, 960_000],

    [6, 1_920_000],
  ])(
    'should schedule retry for attemptCount %s with delay %s',

    async (attemptCount, delay) => {
      const result =
        await service.recordFailure({
          id: 'event-1',

          attemptCount,
        });

      expect(
        repositoryMock.saveFailure,
      ).toHaveBeenCalledWith({
        eventId: 'event-1',

        expectedAttemptCount:
          attemptCount,

        lastAttemptAt: now,

        nextRetryAt:
          new Date(
            now.getTime() + delay,
          ),

        status: 'received',

        errorMessage:
          'webhook_processing_failed',
      });

      expect(result).toBe(true);
    },
  );

  // TEST 8
  it('should stop retrying after eight failed attempts', async () => {
    const result =
      await service.recordFailure({
        id: 'event-1',

        attemptCount: 7,
      });

    expect(
      repositoryMock.saveFailure,
    ).toHaveBeenCalledWith({
      eventId: 'event-1',

      expectedAttemptCount: 7,

      lastAttemptAt: now,

      nextRetryAt: null,

      status: 'failed',

      errorMessage:
        'retry_limit_reached',
    });

    expect(result).toBe(true);
  });

  // TEST 9
  it('should stop immediately for permanent failures', async () => {
    const result =
      await service.recordFailure(
        {
          id: 'event-1',

          attemptCount: 0,
        },

        'permanent',
      );

    expect(
      repositoryMock.saveFailure,
    ).toHaveBeenCalledWith({
      eventId: 'event-1',

      expectedAttemptCount: 0,

      lastAttemptAt: now,

      nextRetryAt: null,

      status: 'failed',

      errorMessage:
        'permanent_processing_failure',
    });

    expect(result).toBe(true);
  });

  // TEST 10
  it('should report a concurrent update without retrying the write', async () => {
    repositoryMock.saveFailure
      .mockResolvedValue(false);

    const result =
      await service.recordFailure({
        id: 'event-1',

        attemptCount: 2,
      });

    expect(result).toBe(false);

    expect(
      repositoryMock.saveFailure,
    ).toHaveBeenCalledTimes(1);
  });

  // TEST 11 - 13
  it.each([-1, 8, 1.5])(
    'should reject invalid attemptCount %s',

    async (attemptCount) => {
      await expect(
        service.recordFailure({
          id: 'event-1',

          attemptCount,
        }),
      ).rejects.toThrow(
        'Invalid webhook attempt count',
      );

      expect(
        repositoryMock.saveFailure,
      ).not.toHaveBeenCalled();
    },
  );

  // TEST 14
  it('should propagate retry persistence failures', async () => {
    repositoryMock.saveFailure
      .mockRejectedValue(
        new Error('Database unavailable'),
      );

    await expect(
      service.recordFailure({
        id: 'event-1',

        attemptCount: 0,
      }),
    ).rejects.toThrow(
      'Database unavailable',
    );
  });
});