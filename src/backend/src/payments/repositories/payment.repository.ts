import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  IPaymentRepository,
  PaymentInvoice,
  PaymentRecord,
  VerifiedPayment,
} from './payment-repository.interface.js';

@Injectable()
export class PaymentRepository implements IPaymentRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async findOwnedInvoice(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    userId: string,
    invoiceId: string,
  ): Promise<PaymentInvoice | null> {
    const workspace = await tx.workspace.findUnique({
      where: { id: workspaceId },
      select: { ownerId: true },
    });
    if (workspace?.ownerId !== userId) return null;

    const membership = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: { select: { name: true } } },
    });
    if (membership?.role.name.toUpperCase() !== 'OWNER') return null;

    const invoice = await tx.invoice.findFirst({
      where: { id: invoiceId, subscription: { workspaceId } },
      select: { id: true, stripeInvoiceId: true, amountDue: true, currency: true, status: true },
    });
    return invoice ? { ...invoice, amountDue: invoice.amountDue.toFixed(2) } : null;
  }

  private async readPayments(tx: Prisma.TransactionClient, invoiceId: string): Promise<PaymentRecord[]> {
    const rows = await tx.payment.findMany({
      where: { invoiceId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true, invoiceId: true, providerPaymentId: true,
        amount: true, currency: true, status: true, paidAt: true, createdAt: true,
      },
    });
    return rows.map((row) => ({ ...row, amount: row.amount.toFixed(2) }));
  }

  async findInvoiceForOwner(workspaceId: string, userId: string, invoiceId: string): Promise<PaymentInvoice | null> {
    return this.prisma.$transaction(
      (tx) => this.findOwnedInvoice(tx, workspaceId, userId, invoiceId),
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async listForOwner(workspaceId: string, userId: string, invoiceId: string): Promise<PaymentRecord[] | null> {
    return this.prisma.$transaction(async (tx) => {
      const invoice = await this.findOwnedInvoice(tx, workspaceId, userId, invoiceId);
      if (!invoice) return null;
      return this.readPayments(tx, invoice.id);
    }, { isolationLevel: 'RepeatableRead' });
  }

  async saveVerifiedPayments(
    workspaceId: string,
    userId: string,
    expected: PaymentInvoice,
    payments: VerifiedPayment[],
  ): Promise<PaymentRecord[] | null> {
    return this.prisma.$transaction(async (tx) => {
      // Authorize again after the network call; do not hold a transaction during Stripe I/O.
      const invoice = await this.findOwnedInvoice(tx, workspaceId, userId, expected.id);
      if (!invoice) return null;
      if (invoice.stripeInvoiceId !== expected.stripeInvoiceId ||
          invoice.status !== 'paid' || invoice.currency !== expected.currency ||
          invoice.amountDue !== expected.amountDue) {
        throw new ConflictException('Invoice changed during payment synchronization');
      }

      // providerPaymentId is unique in the existing schema. Repeated syncs cannot insert duplicates.
      await tx.payment.createMany({
        data: payments.map((payment) => ({ ...payment, invoiceId: invoice.id })),
        skipDuplicates: true,
      });

      // A conflict on a different invoice or different payment values must not be silently ignored.
      const rows = await this.readPayments(tx, invoice.id);
      for (const payment of payments) {
        const saved = rows.find((row) => row.providerPaymentId === payment.providerPaymentId);
        if (!saved || saved.amount !== payment.amount || saved.currency !== payment.currency ||
            saved.status !== payment.status || saved.paidAt?.getTime() !== payment.paidAt.getTime()) {
          throw new ConflictException('Conflicting Stripe payment record');
        }
      }
      return rows;
    }, { isolationLevel: 'RepeatableRead' });
  }
}
