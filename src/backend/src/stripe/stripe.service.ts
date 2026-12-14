import { Inject, Injectable } from '@nestjs/common';
import type Stripe from 'stripe';
import { STRIPE_CLIENT } from './stripe.constants.js';

@Injectable()
export class StripeService {
  constructor(
    @Inject(STRIPE_CLIENT)
    private readonly stripe: Stripe,
  ) {}

  async retrievePrice(
    priceId: string,
  ): Promise<Stripe.Price> {
    return this.stripe.prices.retrieve(priceId);
  }
}