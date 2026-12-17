import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { InvoicePaidRepository } from './invoice-paid.repository.js';
import type { PaidInvoiceData } from './invoice-paid-repository.interface.js';

describe('InvoicePaidRepository', () => {
  let repository: InvoicePaidRepository;
  let moduleRef: TestingModule | undefined;
  const now = new Date('2026-12-15T08:00:00.000Z');
  const data: PaidInvoiceData = {
    workspaceId: 'workspace-1', planId: 'plan-pro', stripeCustomerId: 'cus_test_123',
    stripeSubscriptionId: 'sub_test_123', stripePriceId: 'price_test_pro',
    stripeInvoiceId: 'in_test_123', invoiceNumber: 'TEST-0001', billingReason: 'subscription_create',
    amountDue: 999, amountPaid: 999, unitAmount: 999, currency: 'usd',
    periodStart: new Date(now.getTime() - 86_400_000),
    periodEnd: new Date(now.getTime() + 29 * 86_400_000),
    issuedAt: new Date(now.getTime() - 86_400_000), cancelAtPeriodEnd: false,
  };
  const txMock = {
    webhookEvent: { updateMany: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
    plan: { findUnique: vi.fn() },
    workspace: { updateMany: vi.fn() },
    invoice: { findUnique: vi.fn(), create: vi.fn(), createMany: vi.fn(), updateMany: vi.fn() },
    subscription: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  };
  const prismaMock = { $transaction: vi.fn(), webhookEvent: { findMany: vi.fn(), updateMany: vi.fn() } };
  const claimWhere = (attemptCount: number, eventId = 'event-1') => ({
    id: eventId, status: 'received', eventType: 'invoice.paid', attemptCount: { equals: attemptCount, lt: 8 },
    OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
  });
  const claimData = { status: 'processing', attemptCount: { increment: 1 }, lastAttemptAt: now, nextRetryAt: null };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof txMock) => Promise<unknown>) => callback(txMock));
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.webhookEvent.findFirst.mockResolvedValue(null);
    txMock.plan.findUnique.mockResolvedValue({ name: 'Pro', billingCycle: 'monthly', price: '9.99', stripePriceId: data.stripePriceId, isActive: true });
    txMock.workspace.updateMany.mockResolvedValue({ count: 1 });
    txMock.invoice.findUnique.mockResolvedValue(null);
    txMock.subscription.findUnique.mockResolvedValue(null);
    txMock.subscription.findFirst.mockResolvedValue(null);
    txMock.subscription.findMany.mockResolvedValue([{ id: 'subscription-free', stripeSubscriptionId: null, plan: { name: 'Free' } }]);
    txMock.subscription.updateMany.mockResolvedValue({ count: 1 });
    txMock.subscription.create.mockResolvedValue({ id: 'subscription-pro' });
    txMock.invoice.createMany.mockResolvedValue({ count: 1 });
    txMock.invoice.updateMany.mockResolvedValue({ count: 1 });
    moduleRef = await Test.createTestingModule({ providers: [InvoicePaidRepository, { provide: PrismaService, useValue: prismaMock }] }).compile();
    repository = moduleRef.get(InvoicePaidRepository);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
    vi.useRealTimers();
  });

  function setupRenewalMocks(status = 'active'): PaidInvoiceData {
    const renewalData: PaidInvoiceData = { ...data, billingReason: 'subscription_cycle', stripeInvoiceId: 'in_test_renewal', invoiceNumber: 'TEST-0002' };
    txMock.subscription.findUnique.mockResolvedValue({ id: 'subscription-pro', workspaceId: data.workspaceId, planId: data.planId, stripeSubscriptionId: data.stripeSubscriptionId, status, currentPeriodEnd: renewalData.periodStart });
    return renewalData;
  }

  const existingInvoice = (status: string) => ({ status, subscription: { workspaceId: data.workspaceId, planId: data.planId, stripeSubscriptionId: data.stripeSubscriptionId } });

  it('should find initial and renewal invoice events', async () => {
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);
    expect(await repository.findPendingEvents(20)).toEqual([]);
    expect(prismaMock.webhookEvent.findMany).toHaveBeenCalledWith({
      where: {
        status: 'received', eventType: 'invoice.paid', attemptCount: { lt: 8 },
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
        AND: [{ OR: [
          { payload: { path: ['data', 'object', 'billing_reason'], equals: 'subscription_create' } },
          { payload: { path: ['data', 'object', 'billing_reason'], equals: 'subscription_cycle' } },
        ] }],
      },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], take: 20,
      select: { id: true, providerEventId: true, eventType: true, payload: true, attemptCount: true },
    });
  });

  it('should activate Pro and save invoice in transaction', async () => {
    expect(await repository.processPaidInvoice('event-1', data, 0)).toBe(true);
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(txMock.webhookEvent.updateMany).toHaveBeenCalledWith({ where: claimWhere(0), data: claimData });
    expect(txMock.workspace.updateMany).toHaveBeenCalledWith({ where: { id: data.workspaceId, OR: [{ stripeCustomerId: null }, { stripeCustomerId: data.stripeCustomerId }] }, data: { stripeCustomerId: data.stripeCustomerId } });
    expect(txMock.subscription.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'subscription-free' }), data: { status: 'canceled', currentPeriodEnd: data.periodStart, cancelAtPeriodEnd: false } }));
    expect(txMock.subscription.create).toHaveBeenCalledWith({ data: { workspaceId: data.workspaceId, planId: data.planId, status: 'active', stripeSubscriptionId: data.stripeSubscriptionId, currentPeriodStart: data.periodStart, currentPeriodEnd: data.periodEnd, cancelAtPeriodEnd: false } });
    expect(txMock.invoice.create).toHaveBeenCalledWith({ data: { subscriptionId: 'subscription-pro', stripeInvoiceId: data.stripeInvoiceId, invoiceNumber: data.invoiceNumber, amountDue: '9.99', currency: 'USD', status: 'paid', periodStart: data.periodStart, periodEnd: data.periodEnd, issuedAt: data.issuedAt } });
    expect(txMock.webhookEvent.update).toHaveBeenCalledWith({ where: { id: 'event-1' }, data: { status: 'processed', processedAt: now, errorMessage: null } });
  });

  it('should skip already claimed events', async () => {
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 0 });
    expect(await repository.processPaidInvoice('event-1', data, 2)).toBe(false);
    expect(txMock.webhookEvent.updateMany).toHaveBeenCalledWith({ where: claimWhere(2), data: claimData });
    expect(txMock.plan.findUnique).not.toHaveBeenCalled();
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
  });

  it('should reject payment amount mismatch', async () => {
    await expect(repository.processPaidInvoice('event-1', { ...data, amountPaid: 1 }, 0)).rejects.toThrow('Invoice payment amount mismatch');
    expect(txMock.workspace.updateMany).not.toHaveBeenCalled();
  });

  it('should reject conflicting customers', async () => {
    txMock.workspace.updateMany.mockResolvedValue({ count: 0 });
    await expect(repository.processPaidInvoice('event-1', data, 0)).rejects.toThrow('Workspace or Stripe customer mismatch');
    expect(txMock.subscription.create).not.toHaveBeenCalled();
  });

  it('should not create duplicate invoices', async () => {
    txMock.invoice.findUnique.mockResolvedValue(existingInvoice('paid'));
    expect(await repository.processPaidInvoice('event-1', data, 0)).toBe(true);
    expect(txMock.subscription.create).not.toHaveBeenCalled();
    expect(txMock.invoice.create).not.toHaveBeenCalled();
    expect(txMock.webhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'processed' }) }));
  });

  it('should reject workspaces without one active free plan', async () => {
    txMock.subscription.findMany.mockResolvedValue([]);
    await expect(repository.processPaidInvoice('event-1', data, 0)).rejects.toThrow('Workspace is not eligible for upgrade');
    expect(txMock.subscription.create).not.toHaveBeenCalled();
  });

  it('should renew an existing Pro subscription', async () => {
    const renewalData = setupRenewalMocks();
    expect(await repository.processPaidInvoice('event-renewal', renewalData, 2)).toBe(true);
    expect(txMock.webhookEvent.updateMany).toHaveBeenCalledWith({ where: claimWhere(2, 'event-renewal'), data: claimData });
    expect(txMock.subscription.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'subscription-pro', currentPeriodEnd: renewalData.periodStart }), data: expect.objectContaining({ status: 'active', currentPeriodStart: renewalData.periodStart, currentPeriodEnd: renewalData.periodEnd }) }));
    expect(txMock.invoice.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true, data: [expect.objectContaining({ stripeInvoiceId: renewalData.stripeInvoiceId, status: 'paid' })] }));
    expect(txMock.subscription.create).not.toHaveBeenCalled();
  });

  it('should update an open invoice to paid after retry', async () => {
    const renewalData = setupRenewalMocks();
    txMock.invoice.findUnique.mockResolvedValue(existingInvoice('open'));
    txMock.invoice.createMany.mockResolvedValue({ count: 0 });
    expect(await repository.processPaidInvoice('event-renewal', renewalData, 1)).toBe(true);
    expect(txMock.invoice.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { stripeInvoiceId: renewalData.stripeInvoiceId, subscriptionId: 'subscription-pro', status: { in: ['open', 'paid'] } }, data: expect.objectContaining({ status: 'paid' }) }));
  });

  it('should reject a stale renewal billing period', async () => {
    const renewalData = setupRenewalMocks();
    txMock.subscription.findUnique.mockResolvedValue({ id: 'subscription-pro', workspaceId: data.workspaceId, planId: data.planId, status: 'active', currentPeriodEnd: renewalData.periodEnd });
    await expect(repository.processPaidInvoice('event-renewal', renewalData, 0)).rejects.toThrow('Renewal billing period is stale or overlapping');
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
  });

  it('should reject unknown renewal subscriptions', async () => {
    const renewalData = setupRenewalMocks();
    txMock.subscription.findUnique.mockResolvedValue(null);
    await expect(repository.processPaidInvoice('event-renewal', renewalData, 0)).rejects.toThrow('Local Stripe subscription not found');
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
  });

  it('should not mark renewal processed when invoice synchronization fails', async () => {
    const renewalData = setupRenewalMocks();
    txMock.invoice.updateMany.mockResolvedValue({ count: 0 });
    await expect(repository.processPaidInvoice('event-renewal', renewalData, 0)).rejects.toThrow('Unable to synchronize renewal invoice');
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
  });

  it('should restore an unpaid subscription after successful renewal', async () => {
    const renewalData = setupRenewalMocks('unpaid');
    expect(await repository.processPaidInvoice('event-renewal', renewalData, 0)).toBe(true);
    expect(txMock.subscription.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: { in: ['active', 'past_due', 'unpaid'] } }), data: expect.objectContaining({ status: 'active', currentPeriodEnd: renewalData.periodEnd }) }));
    expect(txMock.subscription.create).not.toHaveBeenCalled();
  });

  it('should not activate a previously canceled Stripe subscription', async () => {
    txMock.webhookEvent.findFirst.mockResolvedValue({ id: 'processed-cancellation-event' });
    await expect(repository.processPaidInvoice('event-1', data, 0)).rejects.toThrow('Stripe subscription has already ended');
    expect(txMock.webhookEvent.findFirst).toHaveBeenCalledWith({ where: { eventType: 'customer.subscription.deleted', status: 'processed', payload: { path: ['data', 'object', 'id'], equals: data.stripeSubscriptionId } }, select: { id: true } });
    expect(txMock.subscription.create).not.toHaveBeenCalled();
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
  });

  it('should not renew a previously canceled Stripe subscription', async () => {
    const renewalData = setupRenewalMocks();
    txMock.webhookEvent.findFirst.mockResolvedValue({ id: 'processed-cancellation-event' });
    await expect(repository.processPaidInvoice('event-renewal', renewalData, 0)).rejects.toThrow('Stripe subscription has already ended');
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
    expect(txMock.invoice.createMany).not.toHaveBeenCalled();
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
  });
});
