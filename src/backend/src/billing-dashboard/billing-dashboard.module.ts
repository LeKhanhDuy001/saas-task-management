import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { BillingDashboardController } from './billing-dashboard.controller.js';
import { BillingDashboardService } from './billing-dashboard.service.js';
import { BILLING_DASHBOARD_REPOSITORY } from './repositories/billing-dashboard-repository.interface.js';
import { BillingDashboardRepository } from './repositories/billing-dashboard.repository.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [BillingDashboardController],
  providers: [BillingDashboardService, {
    provide: BILLING_DASHBOARD_REPOSITORY,
    useClass: BillingDashboardRepository,
  }],
  exports: [BillingDashboardService],
})
export class BillingDashboardModule {}
