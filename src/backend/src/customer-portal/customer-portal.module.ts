import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StripeModule } from '../stripe/stripe.module.js';
import { CustomerPortalController } from './customer-portal.controller.js';
import { CustomerPortalService } from './customer-portal.service.js';
import { PORTAL_REPOSITORY } from './repositories/portal-repository.interface.js';
import { PortalRepository } from './repositories/portal.repository.js';

@Module({
  imports: [PrismaModule, AuthModule, StripeModule],
  controllers: [CustomerPortalController],
  providers: [CustomerPortalService, { provide: PORTAL_REPOSITORY, useClass: PortalRepository }],
  exports: [CustomerPortalService],
})
export class CustomerPortalModule {}
