import 'dotenv/config';
import type { FactoryProvider } from '@nestjs/common';
import Stripe from 'stripe';

import { STRIPE_CLIENT } from './stripe.constants.js';

export const stripeProvider: FactoryProvider<Stripe> = {
  provide: STRIPE_CLIENT,

  useFactory: (): Stripe => {
    const secretKey = process.env.STRIPE_SECRET_KEY;

    if (!secretKey) {
      throw new Error(
        'STRIPE_SECRET_KEY is not configured',
      );
    }

    if (
      !secretKey.startsWith('sk_test_') &&
      !secretKey.startsWith('rk_test_')
    ) {
      throw new Error(
        'Only Stripe test keys are allowed',
      );
    }

    return new Stripe(secretKey);
  },
};