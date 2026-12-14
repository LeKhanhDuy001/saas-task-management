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

  beforeEach(async () => {
    retrievePriceMock.mockReset();

    moduleRef = await Test.createTestingModule({
      imports: [StripeModule],
    })
      .overrideProvider(STRIPE_CLIENT)
      .useValue({
        prices: {
          retrieve: retrievePriceMock,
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
});