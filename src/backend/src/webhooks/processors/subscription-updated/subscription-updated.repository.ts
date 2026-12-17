import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { WEBHOOK_EVENT_STATUS } from '../../webhooks.constants.js';
import { STRIPE_EVENT_TYPE } from '../webhook-processor.constants.js';
import { buildRetryEligibility, buildRetryClaimWhere } from '../../retry/webhook-retry.constants.js';
import type { RetryablePendingWebhookEvent } from '../../repositories/webhook-processor-repository.interface.js';
import type { ISubscriptionUpdatedRepository, SubscriptionUpdatedData, LocalSubscriptionSnapshot } from './subscription-updated-repository.interface.js';

@Injectable()
export class SubscriptionUpdatedRepository implements ISubscriptionUpdatedRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPendingEvents(limit: number): Promise<RetryablePendingWebhookEvent[]> {
    return this.prisma.webhookEvent.findMany({
      where: { ...buildRetryEligibility(new Date()), eventType: STRIPE_EVENT_TYPE.SUBSCRIPTION_UPDATED },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true, providerEventId: true, eventType: true, payload: true, attemptCount: true },
    });
  }
  async findLocalSubscription(stripeSubscriptionId: string): Promise<LocalSubscriptionSnapshot | null> {
    return this.prisma.subscription.findUnique({
      where: { stripeSubscriptionId },
      select: {
        id: true, workspaceId: true, planId: true, stripeSubscriptionId: true,
        status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, updatedAt: true,
        workspace: { select: { stripeCustomerId: true } },
        plan: { select: { stripePriceId: true } },
      },
    });
  }

  async processUpdate(eventId: string, data: SubscriptionUpdatedData, expectedAttemptCount: number): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.webhookEvent.updateMany({
        where: { ...buildRetryClaimWhere(eventId, expectedAttemptCount, now), eventType: STRIPE_EVENT_TYPE.SUBSCRIPTION_UPDATED },
        data: { status: WEBHOOK_EVENT_STATUS.PROCESSING, attemptCount: { increment: 1 }, lastAttemptAt: now, nextRetryAt: null },
      });
      if (claimed.count !== 1) return false;
      const markProcessed = async () => {
        await tx.webhookEvent.update({
          where: { id: eventId },
          data: { status: WEBHOOK_EVENT_STATUS.PROCESSED, processedAt: new Date(), errorMessage: null },
        });
      };
      const snapshot = data.snapshot;
      const updated = await tx.subscription.updateMany({
        where: {
          id: snapshot.id, workspaceId: snapshot.workspaceId, planId: snapshot.planId,
          stripeSubscriptionId: snapshot.stripeSubscriptionId, status: snapshot.status,
          updatedAt: snapshot.updatedAt, currentPeriodEnd: snapshot.currentPeriodEnd,
          cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
        },
        data: { status: data.status, cancelAtPeriodEnd: data.cancelAtPeriodEnd },
      });
      if (updated.count !== 1) throw new Error('Subscription changed during synchronization');
      await markProcessed();
      return true;
    });
  }

  async ignoreEvent(eventId: string, expectedAttemptCount: number): Promise<boolean> {
    const now = new Date();
    const result = await this.prisma.webhookEvent.updateMany({
      where: { ...buildRetryClaimWhere(eventId, expectedAttemptCount, now), eventType: STRIPE_EVENT_TYPE.SUBSCRIPTION_UPDATED },
      data: { status: WEBHOOK_EVENT_STATUS.IGNORED, attemptCount: { increment: 1 }, lastAttemptAt: now,
        nextRetryAt: null, processedAt: now, errorMessage: null },
    });
    return result.count === 1;
  }
}
