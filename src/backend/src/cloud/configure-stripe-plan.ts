import 'dotenv/config';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service.js';
import { validateProStripePrice } from './stripe-plan-config.js';

// Explicit one-off deployment operation, never executed by the application at startup.
// It cannot replace a previously configured Stripe price or use a live Stripe key.
async function configure() {
  const key = process.env.STRIPE_SECRET_KEY;
  const priceId = process.env.STRIPE_PRO_PRICE_ID;
  if (!key || !/^(sk_test_|rk_test_)/.test(key)) throw new Error('A Stripe test key is required');
  if (!priceId || !/^price_[A-Za-z0-9]+$/.test(priceId)) throw new Error('STRIPE_PRO_PRICE_ID is required');
  const prisma = new PrismaService();
  try {
    const plan = await prisma.plan.findUnique({
      where: { name_billingCycle: { name: 'Pro', billingCycle: 'monthly' } },
    });
    if (!plan) throw new Error('Run cloud database migration and reference data initialization first');
    if (plan.stripePriceId && plan.stripePriceId !== priceId) {
      throw new Error('Existing Pro Stripe price differs; review existing subscriptions before changing it');
    }
    const stripePrice = await new Stripe(key).prices.retrieve(priceId);
    validateProStripePrice(stripePrice, Number(plan.price));
    // Recheck the row state at write time. Never overwrite a concurrent change.
    const updated = await prisma.plan.updateMany({
      where: { id: plan.id, price: plan.price, stripePriceId: plan.stripePriceId },
      data: { stripePriceId: priceId, isActive: true },
    });
    if (updated.count !== 1) throw new Error('Plan changed; retry after reviewing the configuration');
    console.log('Pro monthly test plan configured successfully');
  } finally {
    await prisma.$disconnect();
  }
}

configure().catch(() => {
  // Avoid printing SDK errors or connection configuration that may contain secrets.
  console.error('Pro plan configuration failed. Review the test price, RDS connection and existing plan.');
  process.exitCode = 1;
});
