import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StripeModule } from '../stripe/stripe.module.js';
import { WEBHOOK_REPOSITORY } from './webhooks.constants.js';
import { WebhookRepository } from './repositories/webhook.repository.js';
import { WebhooksService } from './webhooks.service.js';
import { WebhooksController } from './webhooks.controller.js';
import { WEBHOOK_PROCESSOR_REPOSITORY } from './processors/webhook-processor.constants.js';
import { WebhookProcessorRepository } from './repositories/webhook-processor.repository.js';
import { WebhookProcessorService } from './processors/webhook-processor.service.js';
import { INVOICE_PAID_REPOSITORY } from './processors/invoice-paid/invoice-paid.constants.js';
import { InvoicePaidRepository } from './processors/invoice-paid/invoice-paid.repository.js';
import { InvoicePaidService } from './processors/invoice-paid/invoice-paid.service.js';
import { INVOICE_PAYMENT_FAILED_REPOSITORY, } from './processors/invoice-payment-failed/invoice-payment-failed.constants.js';
import { InvoicePaymentFailedRepository, } from './processors/invoice-payment-failed/invoice-payment-failed.repository.js';
import { InvoicePaymentFailedService, } from './processors/invoice-payment-failed/invoice-payment-failed.service.js';

@Module({
  imports: [
    PrismaModule,
    StripeModule,
  ],

  controllers: [
    WebhooksController,
  ],

  providers: [
    WebhooksService,
    WebhookProcessorService,
    InvoicePaidService,
    InvoicePaymentFailedService,
    {
      provide: WEBHOOK_REPOSITORY,
      useClass: WebhookRepository,
    },
    {
      provide: WEBHOOK_PROCESSOR_REPOSITORY,
      useClass: WebhookProcessorRepository,
    },
    {
      provide: INVOICE_PAID_REPOSITORY,
      useClass: InvoicePaidRepository,
    },
    {
      provide: INVOICE_PAYMENT_FAILED_REPOSITORY,
      useClass: InvoicePaymentFailedRepository,
    },
    {
      provide: INVOICE_PAYMENT_FAILED_REPOSITORY,
      useClass: InvoicePaymentFailedRepository,
    },
  ],

  exports: [
    WebhooksService,
    WebhookProcessorService,
    InvoicePaidService,
    InvoicePaymentFailedService,
  ],
})
export class WebhooksModule { }