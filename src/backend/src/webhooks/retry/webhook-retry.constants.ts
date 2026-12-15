import type {
  Prisma,
} from '../../generated/prisma/client.js';

import {
  WEBHOOK_EVENT_STATUS,
} from '../webhooks.constants.js';

export const WEBHOOK_RETRY_REPOSITORY =
  Symbol('WEBHOOK_RETRY_REPOSITORY');

export const WEBHOOK_RETRY_CONFIG = {
  MAX_ATTEMPTS: 8,

  BASE_DELAY_MS: 30_000,

  MAX_DELAY_MS: 3_600_000,
} as const;

export function buildRetryEligibility(
  now: Date,
): Prisma.WebhookEventWhereInput {
  return {
    status: WEBHOOK_EVENT_STATUS.RECEIVED,

    attemptCount: {
      lt: WEBHOOK_RETRY_CONFIG.MAX_ATTEMPTS,
    },

    OR: [
      {
        nextRetryAt: null,
      },

      {
        nextRetryAt: {
          lte: now,
        },
      },
    ],
  };
}

export function buildRetryClaimWhere(
  eventId: string,

  expectedAttemptCount: number,

  now: Date,
): Prisma.WebhookEventWhereInput {
  return {
    ...buildRetryEligibility(now),

    id: eventId,

    attemptCount: {
      equals: expectedAttemptCount,

      lt: WEBHOOK_RETRY_CONFIG.MAX_ATTEMPTS,
    },
  };
}