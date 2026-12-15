import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { WEBHOOK_EVENT_STATUS } from '../webhooks.constants.js';
import type { IWebhookRepository, ReceivedWebhookEvent, } from './webhook-repository.interface.js';

@Injectable()
export class WebhookRepository
  implements IWebhookRepository
{
  constructor(private readonly prisma: PrismaService,) {}

  async saveReceivedEvent(
    event: ReceivedWebhookEvent,
  ): Promise<boolean> {
    const result =
      await this.prisma.webhookEvent.createMany({
        data: [
          {
            providerEventId: event.providerEventId,
            eventType: event.eventType,
            payload: event.payload,
            status: WEBHOOK_EVENT_STATUS.RECEIVED,
          },
        ],

        skipDuplicates: true,
      });

    return result.count === 1;
  }
}