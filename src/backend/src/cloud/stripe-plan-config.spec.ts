import type Stripe from 'stripe';
import { validateProStripePrice } from './stripe-plan-config.js';

const valid = {
  active: true, livemode: false, currency: 'usd', unit_amount: 999,
  recurring: { interval: 'month', interval_count: 1 },
} as Stripe.Price;

describe('Cloud Pro test price configuration', () => {
  it('accepts matching test monthly price', () => {
    expect(() => validateProStripePrice(valid, 9.99)).not.toThrow();
  });

  it.each([
    { livemode: true }, { active: false }, { currency: 'eur' },
    { unit_amount: 1000 }, { recurring: null },
    { recurring: { interval: 'year', interval_count: 1 } },
    { recurring: { interval: 'month', interval_count: 3 } },
  ])('rejects invalid Stripe price %j', (override) => {
    expect(() => validateProStripePrice({ ...valid, ...override } as Stripe.Price, 9.99)).toThrow();
  });
});
