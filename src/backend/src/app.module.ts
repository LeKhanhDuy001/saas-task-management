import { Module } from '@nestjs/common';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { HealthController } from './health/health.controller.js';

import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { WorkspacesModule } from './workspaces/workspaces.module.js';

import { PlansModule } from './plans/plans.module.js';
import { SubscriptionsModule } from './subscriptions/subscriptions.module.js';
import { BillingModule } from './billing/billing.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';
import { InvoicesModule } from './invoices/invoices.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { CustomerPortalModule } from './customer-portal/customer-portal.module.js';
import { BillingDashboardModule } from './billing-dashboard/billing-dashboard.module.js';

import { TaskManagementModule } from './modules/task-management.module.js';

@Module({
  imports: [
    PrismaModule,

    AuthModule,
    UsersModule,
    WorkspacesModule,

    PlansModule,
    SubscriptionsModule,
    BillingModule,
    WebhooksModule,
    InvoicesModule,
    PaymentsModule,
    CustomerPortalModule,
    BillingDashboardModule,

    TaskManagementModule,
  ],
  controllers: [
    AppController,
    HealthController,
  ],
  providers: [
    AppService,
  ],
})
export class AppModule {}
