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
import Stripe from 'stripe';
import { createHmac } from 'node:crypto';

describe('StripeService', () => {
  let service: StripeService;
  let moduleRef: TestingModule;

  const retrievePriceMock = vi.fn();

  const createCheckoutSessionMock = vi.fn();

  const retrieveInvoiceMock = vi.fn();

  const retrieveSubscriptionMock = vi.fn();

  beforeEach(async () => {
    retrievePriceMock.mockReset();
    createCheckoutSessionMock.mockReset();
    retrieveInvoiceMock.mockReset();
    retrieveSubscriptionMock.mockReset();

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
        invoices: {
          retrieve: retrieveInvoiceMock,
        },

        subscriptions: {
          retrieve: retrieveSubscriptionMock,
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

  it('should retrieve invoice and subscription', async () => {
    const invoice = {
      id: 'in_test_123',
      status: 'paid',
    };

    const subscription = {
      id: 'sub_test_123',
      status: 'active',
    };

    retrieveInvoiceMock.mockResolvedValue(
      invoice,
    );

    retrieveSubscriptionMock.mockResolvedValue(
      subscription,
    );

    expect(
      await service.retrieveInvoice(
        'in_test_123',
      ),
    ).toEqual(invoice);

    expect(
      await service.retrieveSubscription(
        'sub_test_123',
      ),
    ).toEqual(subscription);

    expect(
      retrieveInvoiceMock,
    ).toHaveBeenCalledWith(
      'in_test_123',
    );

    expect(
      retrieveSubscriptionMock,
    ).toHaveBeenCalledWith(
      'sub_test_123',
    );
  });
});

describe('StripeService webhook verification', () => {
  const stripe = new Stripe('sk_test_unit_only',);
  const service = new StripeService(stripe,);
  const signingSecret = 'whsec_unit_test_secret';
  const mockEvent = {
    id: 'evt_test_signature',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: false,
    created: Math.floor(Date.now() / 1000,),
    data: {
      object: {
        id: 'cs_test_123',
      },
    },
  };
  const payload = JSON.stringify(mockEvent,);

  function createSignature(
    body: string,
  ): string {
    const timestamp = Math.floor(Date.now() / 1000,);
    const signature = createHmac(
      'sha256',
      signingSecret,
    )
      .update(`${timestamp}:${body}`.replace(
        `${timestamp}:`,
        `${timestamp}.`,
      ))
      .digest('hex');

    return `t=${timestamp},v1=${signature}`;
  }

  // TEST 6
  it('should verify a valid webhook signature', () => {
    const signature = createSignature(payload,);

    const event =
      service.constructWebhookEvent(
        Buffer.from(payload),
        signature,
        signingSecret,
      );

    expect(event.id).toBe('evt_test_signature',);
    expect(event.type).toBe('checkout.session.completed',);
  });

  // TEST 7
  it('should reject a modified webhook payload', () => {
    const signature = createSignature(payload,);

    const modifiedPayload =
      JSON.stringify({
        ...mockEvent,
        id: 'evt_modified',
      });

    expect(() =>
      service.constructWebhookEvent(
        Buffer.from(modifiedPayload),
        signature,
        signingSecret,
      ),
    ).toThrow();
  });
});