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
import { SUBSCRIPTION_UPDATED_REPOSITORY, } from './processors/subscription-updated/subscription-updated.constants.js';
import { SubscriptionUpdatedRepository, } from './processors/subscription-updated/subscription-updated.repository.js';
import { SubscriptionUpdatedService, } from './processors/subscription-updated/subscription-updated.service.js';
import { SUBSCRIPTION_CANCELLATION_REPOSITORY, } from './processors/subscription-cancellation/subscription-cancellation.constants.js';
import { SubscriptionCancellationRepository, } from './processors/subscription-cancellation/subscription-cancellation.repository.js';
import { SubscriptionCancellationService, } from './processors/subscription-cancellation/subscription-cancellation.service.js';
import { WebhookWorkerService, } from './workers/webhook-worker.service.js';
import { WEBHOOK_RETRY_REPOSITORY, } from './retry/webhook-retry.constants.js';
import { WebhookRetryRepository, } from './retry/webhook-retry.repository.js';
import { WebhookRetryService, } from './retry/webhook-retry.service.js';
import { WebhookWorkerLockService } from './workers/webhook-worker-lock.service.js';
import { WebhookWorkerSchedulerService } from './workers/webhook-worker-scheduler.service.js';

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
    SubscriptionUpdatedService,
    SubscriptionCancellationService,
    WebhookWorkerService,
    WebhookRetryService,
    WebhookWorkerLockService,
    WebhookWorkerSchedulerService,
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
    {
      provide: SUBSCRIPTION_UPDATED_REPOSITORY,
      useClass: SubscriptionUpdatedRepository,
    },
    {
      provide: SUBSCRIPTION_CANCELLATION_REPOSITORY,
      useClass: SubscriptionCancellationRepository,
    },
    {
      provide: WEBHOOK_RETRY_REPOSITORY,
      useClass: WebhookRetryRepository,
    },
  ],

  exports: [
    WebhooksService,
    WebhookProcessorService,
    InvoicePaidService,
    InvoicePaymentFailedService,
    SubscriptionUpdatedService,
    SubscriptionCancellationService,
    WebhookWorkerService,
    WebhookRetryService,
    WebhookWorkerSchedulerService,
  ],
})
export class WebhooksModule { }