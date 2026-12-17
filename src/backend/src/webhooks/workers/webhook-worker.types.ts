export interface WebhookBatchResult {
  total: number;
  processed: number;
  ignored: number;
  skipped: number;
  failed: number;
}

export type WebhookHandlerName =
  | 'subscription-cancellation'
  | 'checkout-completed'
  | 'invoice-paid'
  | 'invoice-payment-failed'
  | 'subscription-updated';

export interface WebhookHandlerResult {
  handler: WebhookHandlerName;

  result: WebhookBatchResult | null;
}

export interface WebhookWorkerResult
  extends WebhookBatchResult {
  handlerErrors: number;

  handlers: WebhookHandlerResult[];
}