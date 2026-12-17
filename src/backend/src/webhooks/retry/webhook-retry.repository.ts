import { Injectable } from '@nestjs/common';

import {
  PrismaService,
} from '../../prisma/prisma.service.js';

import {
  buildRetryEligibility,
  WEBHOOK_RETRY_CONFIG,
} from './webhook-retry.constants.js';

import type {
  IWebhookRetryRepository,
  WebhookFailureUpdate,
} from './webhook-retry-repository.interface.js';

@Injectable()
export class WebhookRetryRepository
  implements IWebhookRetryRepository
{
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async saveFailure(
    data: WebhookFailureUpdate,
  ): Promise<boolean> {

    const result =
      await this.prisma.webhookEvent.updateMany({
        where: {
          ...buildRetryEligibility(
            data.lastAttemptAt,
          ),

          id: data.eventId,

          attemptCount: {
            equals: data.expectedAttemptCount,

            lt: WEBHOOK_RETRY_CONFIG.MAX_ATTEMPTS,
          },
        },

        data: {
          attemptCount: {
            increment: 1,
          },

          lastAttemptAt:
            data.lastAttemptAt,

          nextRetryAt:
            data.nextRetryAt,

          status:
            data.status,

          errorMessage:
            data.errorMessage,
        },
      });

    return result.count === 1;
  }
}