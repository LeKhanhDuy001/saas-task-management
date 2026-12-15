import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { BillingDashboardResponseDto } from '../dto/billing-dashboard-response.dto.js';
import type { IBillingDashboardRepository } from './billing-dashboard-repository.interface.js';

const planSelect = {
  id: true, name: true, price: true, billingCycle: true,
  maxMembers: true, maxBoards: true, maxStorageMb: true, features: true,
} as const;

@Injectable()
export class BillingDashboardRepository implements IBillingDashboardRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findForOwner(workspaceId: string, userId: string): Promise<BillingDashboardResponseDto | null> {
    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          name: true, ownerId: true, stripeCustomerId: true,
          _count: { select: { members: true, boards: true } },
        },
      });
      if (!workspace || workspace.ownerId !== userId) return null;
      const membership = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: { role: { select: { name: true } } },
      });
      if (membership?.role.name.toUpperCase() !== 'OWNER') return null;

      const now = new Date();
      // Match the established member entitlement policy; a paid period is authoritative.
      const paid = await tx.subscription.findMany({
        where: {
          workspaceId,
          status: { in: ['active', 'past_due'] },
          stripeSubscriptionId: { not: null },
          currentPeriodStart: { lte: now },
          currentPeriodEnd: { gt: now },
          plan: { name: 'Pro', billingCycle: 'monthly', stripePriceId: { not: null } },
        },
        select: { plan: { select: planSelect } },
        take: 2,
      });
      if (paid.length > 1) {
        throw new InternalServerErrorException('Workspace has multiple effective paid subscriptions');
      }
      const effective = paid[0] ?? await tx.subscription.findFirst({
        where: {
          workspaceId, stripeSubscriptionId: null,
          plan: { name: 'Free', billingCycle: 'monthly', price: 0, isActive: true, stripePriceId: null },
        },
        select: { plan: { select: planSelect } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      if (!effective) throw new InternalServerErrorException('Workspace has no valid free plan configuration');
      const plan = effective.plan;
      const features = plan.features;
      const advancedDashboard = typeof features === 'object' && features !== null &&
        !Array.isArray(features) && features.advancedDashboard === true;

      const subscription = await tx.subscription.findFirst({
        where: { workspaceId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, planId: true, status: true, currentPeriodStart: true,
          currentPeriodEnd: true, cancelAtPeriodEnd: true,
          plan: { select: { name: true } },
        },
      });
      const where = { subscription: { workspaceId } };
      const invoiceCount = await tx.invoice.count({ where });
      const invoices = await tx.invoice.findMany({
        where,
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        take: 5,
        select: {
          id: true, subscriptionId: true, stripeInvoiceId: true, invoiceNumber: true,
          amountDue: true, currency: true, status: true, periodStart: true,
          periodEnd: true, issuedAt: true, dueAt: true, createdAt: true,
        },
      });

      return {
        workspaceId, workspaceName: workspace.name,
        effectivePlan: {
          id: plan.id, name: plan.name, price: plan.price.toFixed(2), currency: 'USD',
          billingCycle: plan.billingCycle, maxMembers: plan.maxMembers,
          maxBoards: plan.maxBoards, maxStorageMb: plan.maxStorageMb, advancedDashboard,
        },
        subscription: subscription ? {
          id: subscription.id, planId: subscription.planId, planName: subscription.plan.name,
          status: subscription.status,
          currentPeriodStart: subscription.currentPeriodStart?.toISOString() ?? null,
          currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        } : null,
        usage: { members: workspace._count.members, boards: workspace._count.boards, storageUsedMb: null },
        hasStripeCustomer: Boolean(workspace.stripeCustomerId),
        invoiceCount,
        recentInvoices: invoices.map((invoice) => ({
          ...invoice, amountDue: invoice.amountDue.toFixed(2),
          periodStart: invoice.periodStart?.toISOString() ?? null,
          periodEnd: invoice.periodEnd?.toISOString() ?? null,
          issuedAt: invoice.issuedAt.toISOString(), dueAt: invoice.dueAt?.toISOString() ?? null,
          createdAt: invoice.createdAt.toISOString(),
        })),
        asOf: now.toISOString(),
      };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
