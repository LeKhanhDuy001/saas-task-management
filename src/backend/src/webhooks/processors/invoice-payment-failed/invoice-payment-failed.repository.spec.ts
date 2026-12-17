import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { InvoicePaymentFailedRepository } from './invoice-payment-failed.repository.js';
import type { FailedInvoiceData } from './invoice-payment-failed-repository.interface.js';

describe('InvoicePaymentFailedRepository', () => {
  let repository: InvoicePaymentFailedRepository;
  let moduleRef: TestingModule | undefined;
  const txMock = {
    webhookEvent: { updateMany: vi.fn(), update: vi.fn() },
    subscription: { findUnique: vi.fn() },
    workspace: { findUnique: vi.fn() },
    invoice: { createMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  };
  const prismaMock = {
    $transaction: vi.fn(), webhookEvent: { findMany: vi.fn(), updateMany: vi.fn() },
    subscription: { findUnique: vi.fn() },
  };
  const data: FailedInvoiceData = {
    workspaceId: 'workspace-1', planId: 'plan-pro', stripeCustomerId: 'cus_test_123',
    stripeSubscriptionId: 'sub_test_123', stripeInvoiceId: 'in_test_123', stripePriceId: 'price_test_pro',
    invoiceNumber: 'TEST-1', billingReason: 'subscription_cycle', amountDue: 999, currency: 'usd',
    periodStart: new Date('2026-12-15T00:00:00Z'), periodEnd: new Date('2027-01-15T00:00:00Z'),
    issuedAt: new Date('2026-12-15T00:00:00Z'),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof txMock) => Promise<unknown>) => callback(txMock));
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);
    prismaMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.subscription.findUnique.mockResolvedValue({ id: 'subscription-pro', workspaceId: data.workspaceId, planId: data.planId, plan: { stripePriceId: data.stripePriceId } });
    txMock.workspace.findUnique.mockResolvedValue({ stripeCustomerId: data.stripeCustomerId });
    txMock.invoice.createMany.mockResolvedValue({ count: 1 });
    txMock.invoice.findUnique.mockResolvedValue({ subscriptionId: 'subscription-pro', status: 'open' });
    moduleRef = await Test.createTestingModule({ providers: [InvoicePaymentFailedRepository, { provide: PrismaService, useValue: prismaMock }] }).compile();
    repository = moduleRef.get(InvoicePaymentFailedRepository);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  function claimWhere(attemptCount: number) {
    return { id: 'event-1', status: 'received', eventType: 'invoice.payment_failed', attemptCount: { equals: attemptCount, lt: 8 },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: expect.any(Date) } }] };
  }
  function expectClaim(attemptCount: number) {
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(txMock.webhookEvent.updateMany).toHaveBeenCalledWith({
      where: claimWhere(attemptCount),
      data: { status: 'processing', attemptCount: { increment: 1 }, lastAttemptAt: expect.any(Date), nextRetryAt: null },
    });
  }
  function expectProcessed() {
    expect(txMock.webhookEvent.update).toHaveBeenCalledWith({ where: { id: 'event-1' }, data: { status: 'processed', processedAt: expect.any(Date), errorMessage: null } });
  }
  it('should find pending events eligible for retry', async () => {
    expect(await repository.findPendingEvents(20)).toEqual([]);
    expect(prismaMock.webhookEvent.findMany).toHaveBeenCalledWith({
      where: { status: 'received', eventType: 'invoice.payment_failed', attemptCount: { lt: 8 }, OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: expect.any(Date) } }] },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], take: 20,
      select: { id: true, providerEventId: true, eventType: true, payload: true, attemptCount: true },
    });
  });
  it('should skip already claimed events', async () => {
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 0 });
    expect(await repository.processFailedInvoice('event-1', data, 2)).toBe(false);
    expectClaim(2);
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
    expect(txMock.invoice.createMany).not.toHaveBeenCalled();
  });
  it('should save an open renewal invoice', async () => {
    expect(await repository.processFailedInvoice('event-1', data, 2)).toBe(true);
    expectClaim(2);
    expect(txMock.invoice.createMany).toHaveBeenCalledWith({
      data: [{ subscriptionId: 'subscription-pro', stripeInvoiceId: data.stripeInvoiceId,
        invoiceNumber: data.invoiceNumber, amountDue: '9.99', currency: 'USD', status: 'open',
        periodStart: data.periodStart, periodEnd: data.periodEnd, issuedAt: data.issuedAt }], skipDuplicates: true,
    });
    expectProcessed();
  });
  it('should not create invoices for failed initial checkout', async () => {
    expect(await repository.processFailedInvoice('event-1', { ...data, billingReason: 'subscription_create' }, 0)).toBe(true);
    expect(txMock.invoice.createMany).not.toHaveBeenCalled();
    expectProcessed();
  });
  it('should reject unknown local subscriptions', async () => {
    txMock.subscription.findUnique.mockResolvedValue(null);
    await expect(repository.processFailedInvoice('event-1', data, 0)).rejects.toThrow('Local Stripe subscription not found');
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
  });
  it('should reject mismatched customers', async () => {
    txMock.workspace.findUnique.mockResolvedValue({ stripeCustomerId: 'cus_other' });
    await expect(repository.processFailedInvoice('event-1', data, 0)).rejects.toThrow('Stripe customer mismatch');
    expect(txMock.invoice.createMany).not.toHaveBeenCalled();
  });
  it('should not overwrite an existing paid invoice', async () => {
    txMock.invoice.createMany.mockResolvedValue({ count: 0 });
    txMock.invoice.findUnique.mockResolvedValue({ subscriptionId: 'subscription-pro', status: 'paid' });
    expect(await repository.processFailedInvoice('event-1', data, 0)).toBe(true);
    expect(txMock.invoice.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
    expect(txMock.invoice.update).not.toHaveBeenCalled();
    expect(txMock.invoice.updateMany).not.toHaveBeenCalled();
    expectProcessed();
  });
});
