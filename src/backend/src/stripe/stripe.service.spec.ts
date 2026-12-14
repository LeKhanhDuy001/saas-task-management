import { Test } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { TestingModule } from '@nestjs/testing';
import { STRIPE_CLIENT } from './stripe.constants.js';
import { StripeModule } from './stripe.module.js';
import { StripeService } from './stripe.service.js';

describe('StripeService', () => {
  let service: StripeService;
  let moduleRef: TestingModule;

  const retrievePriceMock = vi.fn();

  const createCheckoutSessionMock = vi.fn();

  beforeEach(async () => {
    retrievePriceMock.mockReset();
    createCheckoutSessionMock.mockReset();

    moduleRef = await Test.createTestingModule({
      imports: [StripeModule],
    })
      .overrideProvider(STRIPE_CLIENT)
      .useValue({
        prices: {
          retrieve: retrievePriceMock,
        },

        checkout: {
          sessions: {
            create: createCheckoutSessionMock,
          },
        },
      })
      .compile();

    service = moduleRef.get<StripeService>(
      StripeService,
    );
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should retrieve a Stripe price', async () => {
    const mockPrice = {
      id: 'price_test_pro',
      active: true,
      currency: 'usd',
      unit_amount: 999,
      livemode: false,
      recurring: {
        interval: 'month',
        interval_count: 1,
      },
    };

    retrievePriceMock.mockResolvedValue(mockPrice);

    const result = await service.retrievePrice(
      'price_test_pro',
    );

    expect(retrievePriceMock).toHaveBeenCalledWith(
      'price_test_pro',
    );

    expect(result).toEqual(mockPrice);
  });

  it('should propagate Stripe API errors', async () => {
    retrievePriceMock.mockRejectedValue(
      new Error('Stripe API error'),
    );

    await expect(
      service.retrievePrice('invalid_price'),
    ).rejects.toThrow('Stripe API error');
  });

  it('should create a subscription checkout session', async () => {
    const mockSession = {
      id: 'cs_test_checkout',
      url: 'https://checkout.stripe.com/test',
      mode: 'subscription',
    };

    createCheckoutSessionMock.mockResolvedValue(
      mockSession,
    );

    const input = {
      workspaceId: 'workspace-1',
      planId: 'plan-pro',
      stripePriceId: 'price_test_pro',
      successUrl: 'http://localhost:5173/billing/success',
      cancelUrl: 'http://localhost:5173/billing/cancel',
      idempotencyKey: 'checkout-attempt-1',
    };

    const result =
      await service.createCheckoutSession(input);

    expect(
      createCheckoutSessionMock,
    ).toHaveBeenCalledWith(
      {
        mode: 'subscription',

        line_items: [
          {
            price: 'price_test_pro',
            quantity: 1,
          },
        ],

        success_url: input.successUrl,

        cancel_url: input.cancelUrl,

        client_reference_id: 'workspace-1',

        metadata: {
          workspaceId: 'workspace-1',
          planId: 'plan-pro',
        },

        subscription_data: {
          metadata: {
            workspaceId: 'workspace-1',
            planId: 'plan-pro',
          },
        },
      },
      {
        idempotencyKey: 'checkout-attempt-1',
      },
    );

    expect(result).toEqual(mockSession);
  });

  it('should propagate checkout session errors', async () => {
    createCheckoutSessionMock.mockRejectedValue(
      new Error('Checkout session failed'),
    );

    await expect(
      service.createCheckoutSession({
        workspaceId: 'workspace-1',

        planId: 'plan-pro',

        stripePriceId: 'invalid-price',

        successUrl:
          'http://localhost:5173/billing/success',

        cancelUrl:
          'http://localhost:5173/billing/cancel',

        idempotencyKey: 'checkout-attempt-2',
      }),
    ).rejects.toThrow('Checkout session failed');
  });
});