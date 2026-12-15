import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PaymentRepository } from './payment.repository.js';
import type { PaymentInvoice, VerifiedPayment } from './payment-repository.interface.js';

describe('PaymentRepository', () => {
  let repository: PaymentRepository;
  let moduleRef: TestingModule | undefined;
  const now = new Date('2026-12-15T00:00:00Z');
  const invoice: PaymentInvoice = { id: 'invoice-1', stripeInvoiceId: 'in_test_1', amountDue: '9.99', currency: 'USD', status: 'paid' };
  const payment: VerifiedPayment = { providerPaymentId: 'inpay_test_1', amount: '9.99', currency: 'USD', status: 'paid', paidAt: now };
  const row = { ...payment, id: 'payment-1', invoiceId: invoice.id, amount: { toFixed: () => '9.99' }, createdAt: now };
  const tx = {
    workspace: { findUnique: vi.fn() },
    workspaceMember: { findUnique: vi.fn() },
    invoice: { findFirst: vi.fn() },
    payment: { findMany: vi.fn(), createMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    prisma.$transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    tx.workspace.findUnique.mockResolvedValue({ ownerId: 'user-1' });
    tx.workspaceMember.findUnique.mockResolvedValue({ role: { name: 'Owner' } });
    tx.invoice.findFirst.mockResolvedValue({ ...invoice, amountDue: { toFixed: () => '9.99' } });
    tx.payment.findMany.mockResolvedValue([row]);
    tx.payment.createMany.mockResolvedValue({ count: 1 });
    moduleRef = await Test.createTestingModule({ providers: [PaymentRepository, { provide: PrismaService, useValue: prisma }] }).compile();
    repository = moduleRef.get(PaymentRepository);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should scope invoice and payment queries to the authenticated workspace', async () => {
    expect(await repository.listForOwner('workspace-1', 'user-1', invoice.id)).toEqual([{ ...row, amount: '9.99' }]);
    expect(tx.invoice.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: invoice.id, subscription: { workspaceId: 'workspace-1' } } }));
    expect(tx.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { invoiceId: invoice.id } }));
  });

  it('should reject a different owner before querying invoice data', async () => {
    tx.workspace.findUnique.mockResolvedValue({ ownerId: 'other-user' });
    expect(await repository.findInvoiceForOwner('workspace-1', 'user-1', invoice.id)).toBeNull();
    expect(tx.invoice.findFirst).not.toHaveBeenCalled();
  });

  it('should reject an owner without valid membership', async () => {
    tx.workspaceMember.findUnique.mockResolvedValue({ role: { name: 'Admin' } });
    expect(await repository.listForOwner('workspace-1', 'user-1', invoice.id)).toBeNull();
    expect(tx.payment.findMany).not.toHaveBeenCalled();
  });

  it('should save verified payments transactionally and tolerate repeated syncs', async () => {
    tx.payment.createMany.mockResolvedValue({ count: 0 });
    expect(await repository.saveVerifiedPayments('workspace-1', 'user-1', invoice, [payment])).toEqual([{ ...row, amount: '9.99' }]);
    expect(tx.payment.createMany).toHaveBeenCalledWith({ data: [{ ...payment, invoiceId: invoice.id }], skipDuplicates: true });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
  });

  it('should reject ownership or amount conflicts during synchronization', async () => {
    tx.payment.findMany.mockResolvedValue([{ ...row, amount: { toFixed: () => '1.00' } }]);
    await expect(repository.saveVerifiedPayments('workspace-1', 'user-1', invoice, [payment])).rejects.toThrow('Conflicting Stripe payment record');
  });

  it('should recheck the invoice state before writing payments', async () => {
    tx.invoice.findFirst.mockResolvedValue({ ...invoice, status: 'open', amountDue: { toFixed: () => '9.99' } });
    await expect(repository.saveVerifiedPayments('workspace-1', 'user-1', invoice, [payment])).rejects.toThrow('Invoice changed during payment synchronization');
    expect(tx.payment.createMany).not.toHaveBeenCalled();
  });
});
