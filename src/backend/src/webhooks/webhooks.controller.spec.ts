import { BadRequestException, } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule, } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { WebhooksController } from './webhooks.controller.js';
import { WebhooksService } from './webhooks.service.js';

describe('WebhooksController', () => {
  let controller: WebhooksController;
  let moduleRef: TestingModule | undefined;
  const serviceMock = {
    handleStripeWebhook:
      vi.fn<
        WebhooksService['handleStripeWebhook']
      >(),
  };
  const rawBody = Buffer.from(
    JSON.stringify({
      id: 'evt_test_123',
      type: 'checkout.session.completed',
    }),
  );
  const signature = 'test_signature';

  beforeEach(async () => {
    vi.resetAllMocks();
    serviceMock.handleStripeWebhook
      .mockResolvedValue({
        received: true,
      });

    moduleRef =
      await Test.createTestingModule({
        controllers: [
          WebhooksController,
        ],
        providers: [
          {
            provide: WebhooksService,
            useValue: serviceMock,
          },
        ],
      }).compile();
    controller = moduleRef.get(
      WebhooksController,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should be defined', () => {expect(controller).toBeDefined();});

  // TEST 2
  it('should forward raw body and signature to service', async () => {
    const result =
      await controller.handleStripeWebhook(
        {
          rawBody,
        },
        signature,
      );

    expect(
      serviceMock.handleStripeWebhook,
    ).toHaveBeenCalledWith(
      rawBody,
      signature,
    );

    expect(result).toEqual({received: true,});
  });

  // TEST 3
  it('should reject missing Stripe-Signature header', () => {
    expect(() =>
      controller.handleStripeWebhook({
        rawBody,
      }),
    ).toThrow('Missing Stripe-Signature header',);

    expect(serviceMock.handleStripeWebhook,).not.toHaveBeenCalled();
  });

  // TEST 4
  it('should reject missing raw request body', () => {
    expect(() =>
      controller.handleStripeWebhook(
        {},
        signature,
      ),
    ).toThrow('Missing raw request body',);

    expect(serviceMock.handleStripeWebhook,).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should propagate service errors', async () => {
    serviceMock.handleStripeWebhook
      .mockRejectedValue(
        new BadRequestException('Invalid Stripe webhook signature',),
      );

    await expect(
      controller.handleStripeWebhook(
        {
          rawBody,
        },
        signature,
      ),
    ).rejects.toThrow(
      'Invalid Stripe webhook signature',
    );
  });
});