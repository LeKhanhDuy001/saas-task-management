import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  IInvoiceRepository,
  InvoicePage,
} from './invoice-repository.interface.js';

@Injectable()
export class InvoiceRepository implements IInvoiceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPageForOwner(
    workspaceId: string,
    userId: string,
    page: number,
    limit: number,
  ): Promise<InvoicePage | null> {
    return this.prisma.$transaction(async (tx) => {
      // Defense in depth: confirm actual ownership and membership in the same snapshot.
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

      // Include all subscription history, including canceled plans.
      const where: Prisma.InvoiceWhereInput = {
        subscription: { workspaceId },
      };

      const total = await tx.invoice.count({ where });
      const invoices = await tx.invoice.findMany({
        where,
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          subscriptionId: true,
          stripeInvoiceId: true,
          invoiceNumber: true,
          amountDue: true,
          currency: true,
          status: true,
          periodStart: true,
          periodEnd: true,
          issuedAt: true,
          dueAt: true,
          createdAt: true,
        },
      });
      return {
        items: invoices.map((invoice) => ({
          ...invoice,
          // Keep exact decimal representation; never convert money to float.
          amountDue: invoice.amountDue.toFixed(2),
        })),
        total,
      };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
