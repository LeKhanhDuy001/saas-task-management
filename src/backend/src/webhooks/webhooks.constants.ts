export const WEBHOOK_REPOSITORY = Symbol('WEBHOOK_REPOSITORY',);

export const WEBHOOK_EVENT_STATUS = {
  RECEIVED: 'received',
  PROCESSING: 'processing',
  PROCESSED: 'processed',
  FAILED: 'failed',
  IGNORED: 'ignored',
} as const;