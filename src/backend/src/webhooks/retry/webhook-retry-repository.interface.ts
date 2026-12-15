export interface RetryEventSnapshot {
  id: string;

  attemptCount: number;
}

export type WebhookFailureKind =
  | 'retryable'
  | 'permanent';

export interface WebhookFailureUpdate {
  eventId: string;

  expectedAttemptCount: number;

  lastAttemptAt: Date;

  nextRetryAt: Date | null;

  status: 'received' | 'failed';

  errorMessage: string;
}

export interface IWebhookRetryRepository {
  saveFailure(
    data: WebhookFailureUpdate,
  ): Promise<boolean>;
}