
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../prisma/prisma.service.js';

import {
  WEBHOOK_EVENT_STATUS,
} from '../webhooks.constants.js';

import {
  SUPPORTED_STRIPE_EVENT_TYPES,
} from '../processors/webhook-processor.constants.js';

import type {
  IWebhookRepository,
  ReceivedWebhookEvent,
} from './webhook-repository.interface.js';

@Injectable()
export class WebhookRepository
  implements IWebhookRepository
{
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async saveReceivedEvent(
    event: ReceivedWebhookEvent,
  ): Promise<boolean> {

    // 1. Check whether the event has a business processor.
    const isSupported =
      SUPPORTED_STRIPE_EVENT_TYPES.has(
        event.eventType,
      );

    // 2. Determine the initial event status.
    const status = isSupported
      ? WEBHOOK_EVENT_STATUS.RECEIVED
      : WEBHOOK_EVENT_STATUS.IGNORED;

    // 3. Save the event and prevent duplicates.
    const result =
      await this.prisma.webhookEvent.createMany({
        data: [
          {
            providerEventId: event.providerEventId,
            eventType: event.eventType,
            payload: event.payload,
            status,

            ...(!isSupported
              ? { processedAt: new Date() }
              : {}),
          },
        ],

        skipDuplicates: true,
      });

    // 4. Return whether a new record was inserted.
    return result.count === 1;
  }
}
