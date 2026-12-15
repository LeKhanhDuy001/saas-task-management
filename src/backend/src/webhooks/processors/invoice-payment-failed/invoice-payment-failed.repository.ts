import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { WEBHOOK_EVENT_STATUS } from '../../webhooks.constants.js';
import { STRIPE_EVENT_TYPE } from '../webhook-processor.constants.js';
import { buildRetryEligibility, buildRetryClaimWhere } from '../../retry/webhook-retry.constants.js';
import type { RetryablePendingWebhookEvent } from '../../repositories/webhook-processor-repository.interface.js';
import type { IInvoicePaymentFailedRepository, FailedInvoiceData } from './invoice-payment-failed-repository.interface.js';

@Injectable()
export class InvoicePaymentFailedRepository implements IInvoicePaymentFailedRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPendingEvents(limit: number): Promise<RetryablePendingWebhookEvent[]> {
    return this.prisma.webhookEvent.findMany({
      where: { ...buildRetryEligibility(new Date()), eventType: STRIPE_EVENT_TYPE.INVOICE_PAYMENT_FAILED },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true, providerEventId: true, eventType: true, payload: true, attemptCount: true },
    });
  }

  async processFailedInvoice(eventId: string, data: FailedInvoiceData, expectedAttemptCount: number): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.webhookEvent.updateMany({
        where: { ...buildRetryClaimWhere(eventId, expectedAttemptCount, now), eventType: STRIPE_EVENT_TYPE.INVOICE_PAYMENT_FAILED },
        data: { status: WEBHOOK_EVENT_STATUS.PROCESSING, attemptCount: { increment: 1 }, lastAttemptAt: now, nextRetryAt: null },
      });
      if (claimed.count !== 1) return false;
      const markProcessed = async () => {
        await tx.webhookEvent.update({
          where: { id: eventId },
          data: { status: WEBHOOK_EVENT_STATUS.PROCESSED, processedAt: new Date(), errorMessage: null },
        });
      };
      // Failed initial checkout must not activate Pro or create an invoice.
      if (data.billingReason === 'subscription_create') {
        await markProcessed();
        return true;
      }
      const subscription = await tx.subscription.findUnique({
        where: { stripeSubscriptionId: data.stripeSubscriptionId },
        include: { plan: true },
      });
      if (!subscription) throw new Error('Local Stripe subscription not found');
      if (subscription.workspaceId !== data.workspaceId || subscription.planId !== data.planId ||
          subscription.plan.stripePriceId !== data.stripePriceId) {
        throw new Error('Failed invoice subscription ownership mismatch');
      }
      const workspace = await tx.workspace.findUnique({
        where: { id: data.workspaceId }, select: { stripeCustomerId: true },
      });
      if (!workspace || workspace.stripeCustomerId !== data.stripeCustomerId) {
        throw new Error('Stripe customer mismatch');
      }
      // createMany + skipDuplicates never overwrites an already-paid invoice.
      await tx.invoice.createMany({
        data: [{
          subscriptionId: subscription.id,
          stripeInvoiceId: data.stripeInvoiceId,
          invoiceNumber: data.invoiceNumber,
          amountDue: (data.amountDue / 100).toFixed(2),
          currency: data.currency.toUpperCase(), status: 'open',
          periodStart: data.periodStart, periodEnd: data.periodEnd, issuedAt: data.issuedAt,
        }],
        skipDuplicates: true,
      });
      const invoice = await tx.invoice.findUnique({
        where: { stripeInvoiceId: data.stripeInvoiceId },
        select: { subscriptionId: true, status: true },
      });
      if (!invoice || invoice.subscriptionId !== subscription.id) {
        throw new Error('Failed invoice ownership mismatch');
      }
      await markProcessed();
      return true;
    });
  }

  async ignoreEvent(eventId: string, expectedAttemptCount: number): Promise<boolean> {
    const now = new Date();
    const result = await this.prisma.webhookEvent.updateMany({
      where: { ...buildRetryClaimWhere(eventId, expectedAttemptCount, now), eventType: STRIPE_EVENT_TYPE.INVOICE_PAYMENT_FAILED },
      data: { status: WEBHOOK_EVENT_STATUS.IGNORED, attemptCount: { increment: 1 }, lastAttemptAt: now,
        nextRetryAt: null, processedAt: now, errorMessage: null },
    });
    return result.count === 1;
  }
}
