import { Module } from '@nestjs/common';
import { stripeProvider } from './stripe.provider.js';
import { StripeService } from './stripe.service.js';

@Module({
  providers: [
    stripeProvider,
    StripeService,
  ],

  exports: [
    StripeService,
  ],
})
export class StripeModule {}