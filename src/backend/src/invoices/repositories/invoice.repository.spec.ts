import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { InvoiceRepository } from './invoice.repository.js';

describe('InvoiceRepository', () => {
  let repository: InvoiceRepository;
  let moduleRef: TestingModule | undefined;
  const now = new Date('2026-12-15T00:00:00Z');
  const invoice = {
    id: 'invoice-1', subscriptionId: 'subscription-1',
    stripeInvoiceId: 'in_test_1', invoiceNumber: 'TEST-0001',
    amountDue: { toFixed: vi.fn(() => '9.99') }, currency: 'USD', status: 'paid',
    periodStart: now, periodEnd: null, issuedAt: now, dueAt: null, createdAt: now,
  };
  const tx = {
    workspace: { findUnique: vi.fn() },
    workspaceMember: { findUnique: vi.fn() },
    invoice: { count: vi.fn(), findMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    invoice.amountDue.toFixed.mockReturnValue('9.99');
    prisma.$transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    tx.workspace.findUnique.mockResolvedValue({ ownerId: 'user-1' });
    tx.workspaceMember.findUnique.mockResolvedValue({ role: { name: 'Owner' } });
    tx.invoice.count.mockResolvedValue(21);
    tx.invoice.findMany.mockResolvedValue([invoice]);
    moduleRef = await Test.createTestingModule({
      providers: [InvoiceRepository, { provide: PrismaService, useValue: prisma }],
    }).compile();
    repository = moduleRef.get(InvoiceRepository);
  });

  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should scope both queries to the workspace and preserve exact decimals', async () => {
    const result = await repository.findPageForOwner('workspace-1', 'user-1', 2, 20);
    const where = { subscription: { workspaceId: 'workspace-1' } };
    expect(tx.workspace.findUnique).toHaveBeenCalledWith({ where: { id: 'workspace-1' }, select: { ownerId: true } });
    expect(tx.workspaceMember.findUnique).toHaveBeenCalledWith({
      where: { workspaceId_userId: { workspaceId: 'workspace-1', userId: 'user-1' } },
      select: { role: { select: { name: true } } },
    });
    expect(tx.invoice.count).toHaveBeenCalledWith({ where });
    expect(tx.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where, orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }], skip: 20, take: 20,
    }));
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    expect(invoice.amountDue.toFixed).toHaveBeenCalledWith(2);
    expect(result).toEqual({ items: [{ ...invoice, amountDue: '9.99' }], total: 21 });
  });

  it('should reject another workspace owner before querying invoices', async () => {
    tx.workspace.findUnique.mockResolvedValue({ ownerId: 'user-2' });
    expect(await repository.findPageForOwner('workspace-1', 'user-1', 1, 20)).toBeNull();
    expect(tx.invoice.findMany).not.toHaveBeenCalled();
    expect(tx.invoice.count).not.toHaveBeenCalled();
  });

  it('should reject an owner without valid owner membership', async () => {
    tx.workspaceMember.findUnique.mockResolvedValue({ role: { name: 'Admin' } });
    expect(await repository.findPageForOwner('workspace-1', 'user-1', 1, 20)).toBeNull();
    expect(tx.invoice.findMany).not.toHaveBeenCalled();
  });
});
