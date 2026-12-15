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
  WebhookWorkerService,
} from './webhook-worker.service.js';

import {
  WebhookProcessorService,
} from '../processors/webhook-processor.service.js';

import {
  InvoicePaidService,
} from '../processors/invoice-paid/invoice-paid.service.js';

import {
  InvoicePaymentFailedService,
} from '../processors/invoice-payment-failed/invoice-payment-failed.service.js';

import {
  SubscriptionUpdatedService,
} from '../processors/subscription-updated/subscription-updated.service.js';

import {
  SubscriptionCancellationService,
} from '../processors/subscription-cancellation/subscription-cancellation.service.js';

import type {
  WebhookBatchResult,
} from './webhook-worker.types.js';

describe('WebhookWorkerService', () => {
  let worker: WebhookWorkerService;

  let moduleRef: TestingModule | undefined;

  const checkoutMock = {
    processPendingCheckoutEvents: vi.fn(),
  };

  const invoicePaidMock = {
    processPendingEvents: vi.fn(),
  };

  const invoiceFailedMock = {
    processPendingEvents: vi.fn(),
  };

  const subscriptionUpdatedMock = {
    processPendingEvents: vi.fn(),
  };

  const cancellationMock = {
    processPendingEvents: vi.fn(),
  };

  const emptyResult: WebhookBatchResult = {
    total: 0,
    processed: 0,
    ignored: 0,
    skipped: 0,
    failed: 0,
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    checkoutMock.processPendingCheckoutEvents
      .mockResolvedValue(emptyResult);

    invoicePaidMock.processPendingEvents
      .mockResolvedValue(emptyResult);

    invoiceFailedMock.processPendingEvents
      .mockResolvedValue(emptyResult);

    subscriptionUpdatedMock.processPendingEvents
      .mockResolvedValue(emptyResult);

    cancellationMock.processPendingEvents
      .mockResolvedValue(emptyResult);

    moduleRef =
      await Test.createTestingModule({
        providers: [
          WebhookWorkerService,

          {
            provide: WebhookProcessorService,

            useValue: checkoutMock,
          },

          {
            provide: InvoicePaidService,

            useValue: invoicePaidMock,
          },

          {
            provide: InvoicePaymentFailedService,

            useValue: invoiceFailedMock,
          },

          {
            provide: SubscriptionUpdatedService,

            useValue: subscriptionUpdatedMock,
          },

          {
            provide:
              SubscriptionCancellationService,

            useValue: cancellationMock,
          },
        ],
      }).compile();

    worker = moduleRef.get(
      WebhookWorkerService,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();

    moduleRef = undefined;
  });

  // TEST 1
  it('should be defined', () => {
    expect(worker).toBeDefined();

    expect(worker.isRunning()).toBe(false);
  });

  // TEST 2
  it('should execute all handlers in the expected order', async () => {
    const order: string[] = [];

    cancellationMock.processPendingEvents
      .mockImplementation(() => {
        order.push('cancellation');

        return Promise.resolve(emptyResult);
      });

    checkoutMock.processPendingCheckoutEvents
      .mockImplementation(() => {
        order.push('checkout');

        return Promise.resolve(emptyResult);
      });

    invoicePaidMock.processPendingEvents
      .mockImplementation(() => {
        order.push('paid');

        return Promise.resolve(emptyResult);
      });

    invoiceFailedMock.processPendingEvents
      .mockImplementation(() => {
        order.push('failed');

        return Promise.resolve(emptyResult);
      });

    subscriptionUpdatedMock.processPendingEvents
      .mockImplementation(() => {
        order.push('updated');

        return Promise.resolve(emptyResult);
      });

    const result = await worker.runOnce();

    expect(order).toEqual([
      'cancellation',

      'checkout',

      'paid',

      'failed',

      'updated',
    ]);

    expect(result?.handlers).toHaveLength(5);

    expect(result?.handlerErrors).toBe(0);
  });

  // TEST 3
  it('should pass batch size to every handler', async () => {
    await worker.runOnce(50);

    expect(
      cancellationMock.processPendingEvents,
    ).toHaveBeenCalledWith(50);

    expect(
      checkoutMock.processPendingCheckoutEvents,
    ).toHaveBeenCalledWith(50);

    expect(
      invoicePaidMock.processPendingEvents,
    ).toHaveBeenCalledWith(50);

    expect(
      invoiceFailedMock.processPendingEvents,
    ).toHaveBeenCalledWith(50);

    expect(
      subscriptionUpdatedMock.processPendingEvents,
    ).toHaveBeenCalledWith(50);
  });

  // TEST 4
  it('should aggregate results from all handlers', async () => {
    cancellationMock.processPendingEvents
      .mockResolvedValue({
        total: 2,

        processed: 2,

        ignored: 0,

        skipped: 0,

        failed: 0,
      });

    invoicePaidMock.processPendingEvents
      .mockResolvedValue({
        total: 5,

        processed: 3,

        ignored: 1,

        skipped: 0,

        failed: 1,
      });

    const result = await worker.runOnce();

    expect(result).toEqual(
      expect.objectContaining({
        total: 7,

        processed: 5,

        ignored: 1,

        skipped: 0,

        failed: 1,

        handlerErrors: 0,
      }),
    );
  });

  // TEST 5
  it('should continue when a handler throws an error', async () => {
    checkoutMock.processPendingCheckoutEvents
      .mockRejectedValue(
        new Error('Database unavailable'),
      );

    const result = await worker.runOnce();

    expect(
      invoicePaidMock.processPendingEvents,
    ).toHaveBeenCalledTimes(1);

    expect(
      invoiceFailedMock.processPendingEvents,
    ).toHaveBeenCalledTimes(1);

    expect(
      subscriptionUpdatedMock.processPendingEvents,
    ).toHaveBeenCalledTimes(1);

    expect(result?.handlerErrors).toBe(1);

    expect(result?.handlers).toContainEqual({
      handler: 'checkout-completed',

      result: null,
    });

    expect(worker.isRunning()).toBe(false);
  });

  // TEST 6
  it('should prevent overlapping worker executions', async () => {
    let release!: (
      result: WebhookBatchResult,
    ) => void;

    const pending =
      new Promise<WebhookBatchResult>(
        (resolve) => {
          release = resolve;
        },
      );

    cancellationMock.processPendingEvents
      .mockReturnValueOnce(pending);

    const firstRun = worker.runOnce();

    try {
      expect(worker.isRunning()).toBe(true);

      const secondRun =
        await worker.runOnce();

      expect(secondRun).toBeNull();

      expect(
        cancellationMock.processPendingEvents,
      ).toHaveBeenCalledTimes(1);

    } finally {
      release(emptyResult);

      await firstRun;
    }

    expect(worker.isRunning()).toBe(false);
  });

  // TEST 7
  it('should allow a new cycle after the previous cycle completes', async () => {
    await worker.runOnce();

    await worker.runOnce();

    expect(
      cancellationMock.processPendingEvents,
    ).toHaveBeenCalledTimes(2);

    expect(
      invoicePaidMock.processPendingEvents,
    ).toHaveBeenCalledTimes(2);

    expect(worker.isRunning()).toBe(false);
  });

  // TEST 8, 9, 10
  it.each([0, 101, 1.5])(
    'should reject invalid batch size %s',

    async (limit) => {
      await expect(
        worker.runOnce(limit),
      ).rejects.toThrow(
        'Invalid webhook worker batch size',
      );

      expect(
        cancellationMock.processPendingEvents,
      ).not.toHaveBeenCalled();

      expect(worker.isRunning()).toBe(false);
    },
  );
});