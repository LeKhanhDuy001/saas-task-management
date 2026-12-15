import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { InternalServerErrorException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BillingDashboardRepository } from './billing-dashboard.repository.js';

describe('BillingDashboardRepository', () => {
  let repository: BillingDashboardRepository;
  let moduleRef: TestingModule | undefined;
  const now = new Date('2026-12-15T00:00:00Z');
  const workspaceId = 'workspace-1';
  const userId = 'user-1';
  const pro = { id: 'plan-pro', name: 'Pro', price: { toFixed: () => '9.99' },
    billingCycle: 'monthly', maxMembers: 30, maxBoards: 50, maxStorageMb: 10240,
    features: { advancedDashboard: true } };
  const free = { ...pro, id: 'plan-free', name: 'Free', price: { toFixed: () => '0.00' },
    maxMembers: 3, maxBoards: 3, maxStorageMb: 100, features: { advancedDashboard: false } };
  const latest = { id: 'subscription-1', planId: 'plan-pro', status: 'active',
    currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
    currentPeriodEnd: new Date('2027-01-01T00:00:00Z'), cancelAtPeriodEnd: true,
    plan: { name: 'Pro' } };
  const invoice = { id: 'invoice-1', subscriptionId: 'subscription-1', stripeInvoiceId: 'in_test_1',
    invoiceNumber: null, amountDue: { toFixed: () => '9.99' }, currency: 'USD', status: 'paid',
    periodStart: now, periodEnd: null, issuedAt: now, dueAt: null, createdAt: now };
  const tx = {
    workspace: { findUnique: vi.fn() }, workspaceMember: { findUnique: vi.fn() },
    subscription: { findMany: vi.fn(), findFirst: vi.fn() },
    invoice: { count: vi.fn(), findMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    prisma.$transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    tx.workspace.findUnique.mockResolvedValue({ name: 'TaskFlow', ownerId: userId, stripeCustomerId: 'cus_test_1', _count: { members: 2, boards: 4 } });
    tx.workspaceMember.findUnique.mockResolvedValue({ role: { name: 'Owner' } });
    tx.subscription.findMany.mockResolvedValue([{ plan: pro }]);
    tx.subscription.findFirst.mockResolvedValue(latest);
    tx.invoice.count.mockResolvedValue(1);
    tx.invoice.findMany.mockResolvedValue([invoice]);
    moduleRef = await Test.createTestingModule({ providers: [BillingDashboardRepository, { provide: PrismaService, useValue: prisma }] }).compile();
    repository = moduleRef.get(BillingDashboardRepository);
  });

  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; vi.useRealTimers(); });

  it('should return effective Pro limits, usage and scoped recent invoices in one snapshot', async () => {
    const result = await repository.findForOwner(workspaceId, userId);
    expect(tx.workspace.findUnique).toHaveBeenCalledWith({ where: { id: workspaceId }, select: { name: true, ownerId: true, stripeCustomerId: true, _count: { select: { members: true, boards: true } } } });
    expect(tx.workspaceMember.findUnique).toHaveBeenCalledWith({ where: { workspaceId_userId: { workspaceId, userId } }, select: { role: { select: { name: true } } } });
    expect(tx.subscription.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId, status: { in: ['active', 'past_due'] }, stripeSubscriptionId: { not: null },
        currentPeriodStart: { lte: now }, currentPeriodEnd: { gt: now },
        plan: { name: 'Pro', billingCycle: 'monthly', stripePriceId: { not: null } } }, take: 2,
    }));
    const where = { subscription: { workspaceId } };
    expect(tx.invoice.count).toHaveBeenCalledWith({ where });
    expect(tx.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({ where, take: 5, orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }] }));
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    expect(result).toEqual(expect.objectContaining({
      workspaceId, workspaceName: 'TaskFlow', effectivePlan: { id: 'plan-pro', name: 'Pro', price: '9.99', currency: 'USD', billingCycle: 'monthly', maxMembers: 30, maxBoards: 50, maxStorageMb: 10240, advancedDashboard: true },
      usage: { members: 2, boards: 4, storageUsedMb: null }, hasStripeCustomer: true, invoiceCount: 1,
      subscription: { id: latest.id, planId: latest.planId, planName: 'Pro', status: 'active', currentPeriodStart: latest.currentPeriodStart.toISOString(), currentPeriodEnd: latest.currentPeriodEnd.toISOString(), cancelAtPeriodEnd: true },
      recentInvoices: [{ ...invoice, amountDue: '9.99', periodStart: now.toISOString(), issuedAt: now.toISOString(), createdAt: now.toISOString() }], asOf: now.toISOString(),
    }));
  });

  it('should show Free entitlement separately from an expired recorded Pro subscription', async () => {
    tx.subscription.findMany.mockResolvedValue([]);
    tx.subscription.findFirst.mockResolvedValueOnce({ plan: free }).mockResolvedValueOnce({ ...latest, currentPeriodEnd: now });
    tx.invoice.count.mockResolvedValue(0);
    tx.invoice.findMany.mockResolvedValue([]);
    const result = await repository.findForOwner(workspaceId, userId);
    expect(tx.subscription.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { workspaceId, stripeSubscriptionId: null, plan: { name: 'Free', billingCycle: 'monthly', price: 0, isActive: true, stripePriceId: null } },
    }));
    expect(result?.effectivePlan).toEqual(expect.objectContaining({ name: 'Free', price: '0.00', maxMembers: 3, advancedDashboard: false }));
    expect(result?.subscription?.planName).toBe('Pro');
    expect(result?.recentInvoices).toEqual([]);
  });

  it('should fail closed when more than one effective paid subscription exists', async () => {
    tx.subscription.findMany.mockResolvedValue([{ plan: pro }, { plan: pro }]);
    await expect(repository.findForOwner(workspaceId, userId)).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(tx.invoice.findMany).not.toHaveBeenCalled();
  });

  it('should fail closed when no effective plan configuration exists', async () => {
    tx.subscription.findMany.mockResolvedValue([]);
    tx.subscription.findFirst.mockResolvedValue(null);
    await expect(repository.findForOwner(workspaceId, userId)).rejects.toThrow('Workspace has no valid free plan configuration');
    expect(tx.invoice.findMany).not.toHaveBeenCalled();
  });

  it('should reject a different workspace owner', async () => {
    tx.workspace.findUnique.mockResolvedValue({ ownerId: 'user-2' });
    expect(await repository.findForOwner(workspaceId, userId)).toBeNull();
    expect(tx.subscription.findMany).not.toHaveBeenCalled();
    expect(tx.invoice.findMany).not.toHaveBeenCalled();
  });

  it('should reject an owner without OWNER membership', async () => {
    tx.workspaceMember.findUnique.mockResolvedValue({ role: { name: 'Admin' } });
    expect(await repository.findForOwner(workspaceId, userId)).toBeNull();
    expect(tx.subscription.findMany).not.toHaveBeenCalled();
  });

  it('should propagate a database failure rather than report false usage', async () => {
    tx.invoice.count.mockRejectedValue(new Error('Database unavailable'));
    await expect(repository.findForOwner(workspaceId, userId)).rejects.toThrow('Database unavailable');
  });
});
