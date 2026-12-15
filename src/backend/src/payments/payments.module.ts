import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StripeModule } from '../stripe/stripe.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { PAYMENT_REPOSITORY } from './repositories/payment-repository.interface.js';
import { PaymentRepository } from './repositories/payment.repository.js';

@Module({
  imports: [PrismaModule, AuthModule, StripeModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, { provide: PAYMENT_REPOSITORY, useClass: PaymentRepository }],
  exports: [PaymentsService],
})
export class PaymentsModule {}
