import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';

import { SubscriptionsController } from './subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions.service.js';

import {
  SUBSCRIPTION_REPOSITORY,
} from './repositories/subscription-repository.interface.js';

import {
  SubscriptionRepository,
} from './repositories/subscription.repository.js';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
  ],

  controllers: [
    SubscriptionsController,
  ],

  providers: [
    SubscriptionsService,
    {
      provide: SUBSCRIPTION_REPOSITORY,
      useClass: SubscriptionRepository,
    },
  ],

  exports: [
    SubscriptionsService,
  ],
})
export class SubscriptionsModule {}