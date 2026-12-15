import {
  Injectable,
  Logger,
} from '@nestjs/common';

import {
  WebhookProcessorService,
} from '../processors/webhook-processor.service.js';

import {
  InvoicePaidService,
} from '../processors/invoice-paid/invoice-paid.service.js';

import {
  InvoicePaymentFailedService,
} from '../processors/invoice-payment-failed/invoice-payment-failed.service.js';

import {
  SubscriptionUpdatedService,
} from '../processors/subscription-updated/subscription-updated.service.js';

import {
  SubscriptionCancellationService,
} from '../processors/subscription-cancellation/subscription-cancellation.service.js';

import type {
  WebhookBatchResult,
  WebhookHandlerName,
  WebhookHandlerResult,
  WebhookWorkerResult,
} from './webhook-worker.types.js';

@Injectable()
export class WebhookWorkerService {
  private readonly logger = new Logger(
    WebhookWorkerService.name,
  );

  private running = false;

  constructor(
    private readonly checkoutProcessor:
      WebhookProcessorService,

    private readonly invoicePaidService:
      InvoicePaidService,

    private readonly invoicePaymentFailedService:
      InvoicePaymentFailedService,

    private readonly subscriptionUpdatedService:
      SubscriptionUpdatedService,

    private readonly subscriptionCancellationService:
      SubscriptionCancellationService,
  ) {}

  // 1. Chạy một chu kỳ Worker
  async runOnce(
    limit = 20,
  ): Promise<WebhookWorkerResult | null> {

    // 1.1. Kiểm tra batch size
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new Error(
        'Invalid webhook worker batch size',
      );
    }

    // 1.2. Ngăn chạy chồng lấn
    if (this.running) {
      return null;
    }

    this.running = true;

    try {
      // 2. Khởi tạo kết quả
      const summary: WebhookWorkerResult = {
        total: 0,

        processed: 0,

        ignored: 0,

        skipped: 0,

        failed: 0,

        handlerErrors: 0,

        handlers: [],
      };

      // 3. Danh sách các Handler
      const handlers: {
        name: WebhookHandlerName;

        run: () => Promise<WebhookBatchResult>;
      }[] = [
        {
          name: 'subscription-cancellation',

          run: () =>
            this.subscriptionCancellationService
              .processPendingEvents(limit),
        },

        {
          name: 'checkout-completed',

          run: () =>
            this.checkoutProcessor
              .processPendingCheckoutEvents(limit),
        },

        {
          name: 'invoice-paid',

          run: () =>
            this.invoicePaidService
              .processPendingEvents(limit),
        },

        {
          name: 'invoice-payment-failed',

          run: () =>
            this.invoicePaymentFailedService
              .processPendingEvents(limit),
        },

        {
          name: 'subscription-updated',

          run: () =>
            this.subscriptionUpdatedService
              .processPendingEvents(limit),
        },
      ];

      // 4. Thực hiện lần lượt từng Handler
      for (const handler of handlers) {
        const execution =
          await this.runHandler(
            handler.name,

            handler.run,
          );

        summary.handlers.push(execution);

        // Handler gặp lỗi ở cấp độ batch
        if (!execution.result) {
          summary.handlerErrors++;

          continue;
        }

        // 5. Tổng hợp kết quả
        summary.total +=
          execution.result.total;

        summary.processed +=
          execution.result.processed;

        summary.ignored +=
          execution.result.ignored;

        summary.skipped +=
          execution.result.skipped;

        summary.failed +=
          execution.result.failed;
      }

      // 6. Ghi Log kết quả
      if (
        summary.total > 0 ||
        summary.handlerErrors > 0
      ) {
        this.logger.log(
          `Webhook cycle completed: ` +
          `total=${summary.total}, ` +
          `processed=${summary.processed}, ` +
          `ignored=${summary.ignored}, ` +
          `skipped=${summary.skipped}, ` +
          `failed=${summary.failed}, ` +
          `handlerErrors=${summary.handlerErrors}`,
        );
      }

      return summary;

    } finally {
      // 7. Giải phóng trạng thái Worker
      this.running = false;
    }
  }

  // 8. Kiểm tra Worker đang chạy hay không
  isRunning(): boolean {
    return this.running;
  }

  // 9. Thực thi một Handler độc lập
  private async runHandler(
    handler: WebhookHandlerName,

    execute: () => Promise<WebhookBatchResult>,
  ): Promise<WebhookHandlerResult> {

    try {
      const result = await execute();

      return {
        handler,

        result,
      };

    } catch {
      this.logger.error(
        `Webhook handler failed: ${handler}`,
      );

      return {
        handler,

        result: null,
      };
    }
  }
}