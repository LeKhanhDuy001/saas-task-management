import type Stripe from 'stripe';

/** Match the same test-mode and pricing rules as BillingService. */
export function validateProStripePrice(price: Stripe.Price, monthlyUsd: number): void {
  if (!Number.isFinite(monthlyUsd) || monthlyUsd <= 0 ||
      !price.active || price.livemode || price.currency !== 'usd' ||
      price.unit_amount !== Math.round(monthlyUsd * 100) ||
      price.recurring?.interval !== 'month' || price.recurring.interval_count !== 1) {
    throw new Error('Stripe test price must be active, USD, monthly and match the database plan price');
  }
}
