import {
  Inject,
  Injectable,
} from '@nestjs/common';

import {
  WEBHOOK_EVENT_STATUS,
} from '../webhooks.constants.js';

import {
  WEBHOOK_RETRY_CONFIG,
  WEBHOOK_RETRY_REPOSITORY,
} from './webhook-retry.constants.js';

import type {
  IWebhookRetryRepository,
  RetryEventSnapshot,
  WebhookFailureKind,
} from './webhook-retry-repository.interface.js';

@Injectable()
export class WebhookRetryService {
  constructor(
    @Inject(WEBHOOK_RETRY_REPOSITORY)
    private readonly repository:
      IWebhookRetryRepository,
  ) {}

  // 1. Ghi nhận lần xử lý thất bại
  async recordFailure(
    event: RetryEventSnapshot,

    failureKind: WebhookFailureKind =
      'retryable',
  ): Promise<boolean> {

    // 1.1. Kiểm tra dữ liệu đầu vào
    if (
      !Number.isInteger(event.attemptCount) ||
      event.attemptCount < 0 ||
      event.attemptCount >=
        WEBHOOK_RETRY_CONFIG.MAX_ATTEMPTS
    ) {
      throw new Error(
        'Invalid webhook attempt count',
      );
    }

    // 1.2. Tính số lần đã thử
    const attemptCount =
      event.attemptCount + 1;

    const now = new Date();

    // 1.3. Xác định có dừng Retry không
    const exhausted =
      attemptCount >=
        WEBHOOK_RETRY_CONFIG.MAX_ATTEMPTS;

    const permanent =
      failureKind === 'permanent';

    const terminal =
      exhausted || permanent;

    // 1.4. Tính thời điểm Retry tiếp theo
    const nextRetryAt = terminal
      ? null
      : new Date(
          now.getTime() +
          this.calculateDelay(attemptCount),
        );

    // 1.5. Xác định thông báo lỗi an toàn
    const errorMessage = permanent
      ? 'permanent_processing_failure'
      : exhausted
        ? 'retry_limit_reached'
        : 'webhook_processing_failed';

    // 1.6. Lưu kết quả
    return this.repository.saveFailure({
      eventId:
        event.id,

      expectedAttemptCount:
        event.attemptCount,

      lastAttemptAt:
        now,

      nextRetryAt,

      status: terminal
        ? WEBHOOK_EVENT_STATUS.FAILED
        : WEBHOOK_EVENT_STATUS.RECEIVED,

      errorMessage,
    });
  }

  // 2. Tính Exponential Backoff
  private calculateDelay(
    attemptCount: number,
  ): number {

    const delay =
      WEBHOOK_RETRY_CONFIG.BASE_DELAY_MS *
      2 ** (attemptCount - 1);

    return Math.min(
      delay,

      WEBHOOK_RETRY_CONFIG.MAX_DELAY_MS,
    );
  }
}