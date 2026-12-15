import type {Prisma,} from '../../generated/prisma/client.js';

export interface ReceivedWebhookEvent {
  providerEventId: string;
  eventType: string;
  payload: Prisma.InputJsonObject;
}

export interface IWebhookRepository {
  saveReceivedEvent(
    event: ReceivedWebhookEvent,
  ): Promise<boolean>;
}