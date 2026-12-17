import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { SubscriptionUpdatedRepository } from './subscription-updated.repository.js';
import type { SubscriptionUpdatedData, LocalSubscriptionSnapshot } from './subscription-updated-repository.interface.js';

describe('SubscriptionUpdatedRepository', () => {
  let repository: SubscriptionUpdatedRepository;
  let moduleRef: TestingModule | undefined;
  const txMock = {
    webhookEvent: { updateMany: vi.fn(), update: vi.fn() },
    subscription: { updateMany: vi.fn() },
  };
  const prismaMock = {
    $transaction: vi.fn(), webhookEvent: { findMany: vi.fn(), updateMany: vi.fn() },
    subscription: { findUnique: vi.fn() },
  };
  const snapshot: LocalSubscriptionSnapshot = {
    id: 'subscription-pro', workspaceId: 'workspace-1', planId: 'plan-pro',
    stripeSubscriptionId: 'sub_test_123', status: 'active', currentPeriodEnd: new Date('2027-01-15T00:00:00Z'),
    cancelAtPeriodEnd: false, updatedAt: new Date('2026-12-15T00:00:00Z'),
    workspace: { stripeCustomerId: 'cus_test_123' }, plan: { stripePriceId: 'price_test_pro' },
  };
  const data: SubscriptionUpdatedData = { snapshot, status: 'past_due', cancelAtPeriodEnd: true };

  beforeEach(async () => {
    vi.resetAllMocks();
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof txMock) => Promise<unknown>) => callback(txMock));
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);
    prismaMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.subscription.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.subscription.findUnique.mockResolvedValue(snapshot);
    moduleRef = await Test.createTestingModule({ providers: [SubscriptionUpdatedRepository, { provide: PrismaService, useValue: prismaMock }] }).compile();
    repository = moduleRef.get(SubscriptionUpdatedRepository);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  function claimWhere(attemptCount: number) {
    return { id: 'event-1', status: 'received', eventType: 'customer.subscription.updated', attemptCount: { equals: attemptCount, lt: 8 },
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
      where: { status: 'received', eventType: 'customer.subscription.updated', attemptCount: { lt: 8 }, OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: expect.any(Date) } }] },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], take: 20,
      select: { id: true, providerEventId: true, eventType: true, payload: true, attemptCount: true },
    });
  });
  it('should skip already claimed events', async () => {
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 0 });
    expect(await repository.processUpdate('event-1', data, 2)).toBe(false);
    expectClaim(2);
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
  });
  it('should retrieve the local subscription snapshot', async () => {
    expect(await repository.findLocalSubscription('sub_test_123')).toEqual(snapshot);
    expect(prismaMock.subscription.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { stripeSubscriptionId: 'sub_test_123' } }));
  });
  it('should synchronize subscription without changing its paid period', async () => {
    expect(await repository.processUpdate('event-1', data, 2)).toBe(true);
    expectClaim(2);
    expect(txMock.subscription.updateMany).toHaveBeenCalledWith({
      where: { id: snapshot.id, workspaceId: snapshot.workspaceId, planId: snapshot.planId,
        stripeSubscriptionId: snapshot.stripeSubscriptionId, status: snapshot.status,
        updatedAt: snapshot.updatedAt, currentPeriodEnd: snapshot.currentPeriodEnd, cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd },
      data: { status: 'past_due', cancelAtPeriodEnd: true },
    });
    expectProcessed();
  });
  it('should reject concurrent subscription changes', async () => {
    txMock.subscription.updateMany.mockResolvedValue({ count: 0 });
    await expect(repository.processUpdate('event-1', data, 0)).rejects.toThrow('Subscription changed during synchronization');
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
  });
  it('should ignore unrelated subscription events', async () => {
    expect(await repository.ignoreEvent('event-1', 2)).toBe(true);
    expect(prismaMock.webhookEvent.updateMany).toHaveBeenCalledWith({
      where: claimWhere(2),
      data: { status: 'ignored', attemptCount: { increment: 1 }, lastAttemptAt: expect.any(Date), nextRetryAt: null, processedAt: expect.any(Date), errorMessage: null },
    });
  });
});
