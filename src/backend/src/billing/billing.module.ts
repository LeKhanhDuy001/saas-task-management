import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StripeModule } from '../stripe/stripe.module.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { BILLING_REPOSITORY } from './billing.constants.js';
import { BillingRepository } from './repositories/billing.repository.js';
import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';

@Module({
  imports: [
    AuthModule,
    PrismaModule,
    StripeModule,
  ],

  controllers: [
    BillingController,
  ],

  providers: [
    BillingService,
    JwtAuthGuard,
    WorkspaceMemberGuard,
    WorkspaceRoleGuard,
    {
      provide: BILLING_REPOSITORY,
      useClass: BillingRepository,
    },
  ],

  exports: [
    BillingService,
  ],
})
export class BillingModule {}