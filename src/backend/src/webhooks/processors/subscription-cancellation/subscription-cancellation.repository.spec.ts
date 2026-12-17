import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { SubscriptionCancellationRepository } from './subscription-cancellation.repository.js';
import type { SubscriptionCancellationData } from './subscription-cancellation-repository.interface.js';

describe('SubscriptionCancellationRepository', () => {
  let repository: SubscriptionCancellationRepository;
  let moduleRef: TestingModule | undefined;
  const txMock = {
    webhookEvent: { updateMany: vi.fn(), update: vi.fn() },
    workspace: { updateMany: vi.fn(), findUnique: vi.fn() },
    subscription: { findUnique: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    plan: { findUnique: vi.fn() },
  };
  const prismaMock = {
    $transaction: vi.fn(), webhookEvent: { findMany: vi.fn(), updateMany: vi.fn() },
    subscription: { findUnique: vi.fn() },
  };
  const data: SubscriptionCancellationData = {
    workspaceId: 'workspace-1', planId: 'plan-pro', stripeCustomerId: 'cus_test_123', stripeSubscriptionId: 'sub_test_123',
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof txMock) => Promise<unknown>) => callback(txMock));
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);
    prismaMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.workspace.updateMany.mockResolvedValue({ count: 1 });
    txMock.workspace.findUnique.mockResolvedValue({ stripeCustomerId: data.stripeCustomerId });
    txMock.subscription.findUnique.mockResolvedValue({ id: 'subscription-pro', workspaceId: data.workspaceId, planId: data.planId, stripeSubscriptionId: data.stripeSubscriptionId, status: 'active' });
    txMock.subscription.findFirst.mockResolvedValue(null);
    txMock.subscription.updateMany.mockResolvedValue({ count: 1 });
    txMock.plan.findUnique.mockResolvedValue({ id: 'plan-free', name: 'Free', price: '0', stripePriceId: null, isActive: true });
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 'subscription-pro' });
    moduleRef = await Test.createTestingModule({ providers: [SubscriptionCancellationRepository, { provide: PrismaService, useValue: prismaMock }] }).compile();
    repository = moduleRef.get(SubscriptionCancellationRepository);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  function claimWhere(attemptCount: number) {
    return { id: 'event-1', status: 'received', eventType: 'customer.subscription.deleted', attemptCount: { equals: attemptCount, lt: 8 },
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
      where: { status: 'received', eventType: 'customer.subscription.deleted', attemptCount: { lt: 8 }, OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: expect.any(Date) } }] },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], take: 20,
      select: { id: true, providerEventId: true, eventType: true, payload: true, attemptCount: true },
    });
  });
  it('should skip already claimed events', async () => {
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 0 });
    expect(await repository.processCancellation('event-1', data, 2)).toBe(false);
    expectClaim(2);
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
  });
  it('should detect an existing local subscription', async () => {
    expect(await repository.hasLocalSubscription('sub_test_123')).toBe(true);
    expect(prismaMock.subscription.findUnique).toHaveBeenCalledWith({ where: { stripeSubscriptionId: 'sub_test_123' }, select: { id: true } });
  });
  it('should cancel Pro and create Free inside transaction', async () => {
    expect(await repository.processCancellation('event-1', data, 2)).toBe(true);
    expectClaim(2);
    expect(txMock.workspace.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: data.workspaceId, OR: [{ stripeCustomerId: null }, { stripeCustomerId: data.stripeCustomerId }] } }));
    expect(txMock.subscription.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'subscription-pro', stripeSubscriptionId: data.stripeSubscriptionId }), data: { status: 'canceled', cancelAtPeriodEnd: false } }));
    expect(txMock.subscription.create).toHaveBeenCalledWith({ data: { workspaceId: data.workspaceId, planId: 'plan-free', status: 'active', stripeSubscriptionId: null, currentPeriodStart: expect.any(Date), currentPeriodEnd: null, cancelAtPeriodEnd: false } });
    expectProcessed();
  });
  it('should record cancellation before initial activation', async () => {
    txMock.subscription.findUnique.mockResolvedValue(null);
    expect(await repository.processCancellation('event-1', data, 0)).toBe(true);
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
    expect(txMock.subscription.create).not.toHaveBeenCalled();
    expectProcessed();
  });
  it.each([{ id: 'existing-free', status: 'active', stripeSubscriptionId: null }, { id: 'new-pro', status: 'active', stripeSubscriptionId: 'sub_new' }])('should preserve another subscription: $id', async (other) => {
    txMock.subscription.findFirst.mockResolvedValue(other);
    expect(await repository.processCancellation('event-1', data, 0)).toBe(true);
    expect(txMock.subscription.create).not.toHaveBeenCalled();
    expect(txMock.subscription.updateMany).toHaveBeenCalledTimes(1);
    expect(txMock.subscription.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'subscription-pro' }) }));
    expectProcessed();
  });
  it('should reject cancellation when Free plan is unavailable', async () => {
    txMock.plan.findUnique.mockResolvedValue(null);
    await expect(repository.processCancellation('event-1', data, 0)).rejects.toThrow('Active free plan not found');
    expect(txMock.subscription.create).not.toHaveBeenCalled();
    expect(txMock.webhookEvent.update).not.toHaveBeenCalled();
  });
  it('should reject subscription ownership mismatch', async () => {
    txMock.subscription.findUnique.mockResolvedValue({ workspaceId: 'another-workspace', planId: data.planId });
    await expect(repository.processCancellation('event-1', data, 0)).rejects.toThrow('Cancellation subscription ownership mismatch');
    expect(txMock.subscription.updateMany).not.toHaveBeenCalled();
    expect(txMock.subscription.create).not.toHaveBeenCalled();
  });
});
