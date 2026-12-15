import { Test } from '@nestjs/testing';
import type { TestingModule, } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { InvoicePaidRepository } from './invoice-paid.repository.js';
import type { PaidInvoiceData, } from './invoice-paid-repository.interface.js';

describe('InvoicePaidRepository', () => {
  let repository: InvoicePaidRepository;
  let moduleRef: TestingModule | undefined;
  const txMock = {
    webhookEvent: {
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    plan: {findUnique: vi.fn(),},
    workspace: {updateMany: vi.fn(),},
    subscription: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    invoice: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  };

  const prismaMock = {
    $transaction: vi.fn(),

    webhookEvent: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
  };

  const data: PaidInvoiceData = {
    workspaceId: 'workspace-1',
    planId: 'plan-pro',
    stripeCustomerId: 'cus_test_123',
    stripeSubscriptionId: 'sub_test_123',
    stripePriceId: 'price_test_pro',
    stripeInvoiceId: 'in_test_123',
    invoiceNumber: 'TEST-0001',
    amountDue: 999,
    amountPaid: 999,
    unitAmount: 999,
    currency: 'usd',
    periodStart: new Date(Date.now() - 60000),
    periodEnd: new Date(Date.now() + 30 * 86400000),
    issuedAt: new Date(),
    cancelAtPeriodEnd: false,
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    prismaMock.$transaction.mockImplementation(
      async (
        callback: (
          tx: typeof txMock,
        ) => Promise<unknown>,
      ) => callback(txMock),
    );

    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    txMock.plan.findUnique
      .mockResolvedValue({
        name: 'Pro',
        isActive: true,
        billingCycle: 'monthly',
        stripePriceId: 'price_test_pro',
        price: '9.99',
      });
    txMock.workspace.updateMany.mockResolvedValue({ count: 1 });
    txMock.invoice.findUnique.mockResolvedValue(null);
    txMock.subscription.findUnique.mockResolvedValue(null);
    txMock.subscription.findFirst.mockResolvedValue(null);
    txMock.subscription.findMany
      .mockResolvedValue([
        {
          id: 'subscription-free',
          stripeSubscriptionId: null,
          plan: {name: 'Free',},
        },
      ]);
    txMock.subscription.updateMany.mockResolvedValue({ count: 1 });
    txMock.subscription.create.mockResolvedValue({id: 'subscription-pro',});

    moduleRef =
      await Test.createTestingModule({
        providers: [
          InvoicePaidRepository,
          {
            provide: PrismaService,
            useValue: prismaMock,
          },
        ],
      }).compile();
    repository = moduleRef.get(InvoicePaidRepository,);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should find pending initial invoice events', async () => {
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);
    await repository.findPendingEvents(20);
    expect(
      prismaMock.webhookEvent.findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'received',
          eventType: 'invoice.paid',
          payload: {
            path: [
              'data',
              'object',
              'billing_reason',
            ],
            equals: 'subscription_create',
          },
        },
        take: 20,
      }),
    );
  });

  // TEST 2
  it('should activate Pro and save invoice in transaction', async () => {
    const result =
      await repository.processPaidInvoice(
        'event-1',
        data,
      );

    expect(prismaMock.$transaction,).toHaveBeenCalledTimes(1);

    expect(
      txMock.subscription.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'canceled',
        }),
      }),
    );

    expect(
      txMock.subscription.create,
    ).toHaveBeenCalledWith({
      data: {
        workspaceId: data.workspaceId,
        planId: data.planId,
        status: 'active',
        stripeSubscriptionId: data.stripeSubscriptionId,
        currentPeriodStart: data.periodStart,
        currentPeriodEnd: data.periodEnd,
        cancelAtPeriodEnd: false,
      },
    });

    expect(
      txMock.invoice.create,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subscriptionId: 'subscription-pro',
          stripeInvoiceId: data.stripeInvoiceId,
          amountDue: '9.99',
          currency: 'USD',
          status: 'paid',
        }),
      }),
    );

    expect(
      txMock.webhookEvent.update,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'processed',
        }),
      }),
    );
    expect(result).toBe(true);
  });

  // TEST 3
  it('should skip already claimed events', async () => {
    txMock.webhookEvent.updateMany.mockResolvedValue({ count: 0 });
    const result =
      await repository.processPaidInvoice(
        'event-1',
        data,
      );
    expect(result).toBe(false);
    expect(txMock.subscription.create,).not.toHaveBeenCalled();
  });

  // TEST 4
  it('should reject payment amount mismatch', async () => {
    await expect(
      repository.processPaidInvoice(
        'event-1',
        {
          ...data,
          amountPaid: 100,
        },
      ),
    ).rejects.toThrow(
      'Invoice payment amount mismatch',
    );

    expect(txMock.subscription.create,).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject conflicting customers', async () => {
    txMock.workspace.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      repository.processPaidInvoice(
        'event-1',
        data,
      ),
    ).rejects.toThrow(
      'Workspace or Stripe customer mismatch',
    );

    expect(txMock.subscription.create,).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should not create duplicate invoices', async () => {
    txMock.invoice.findUnique
      .mockResolvedValue({
        subscription: {
          workspaceId: data.workspaceId,
          planId: data.planId,
          stripeSubscriptionId: data.stripeSubscriptionId,
        },
      });

    const result =
      await repository.processPaidInvoice(
        'event-1',
        data,
      );

    expect(result).toBe(true);
    expect(txMock.subscription.create,).not.toHaveBeenCalled();
    expect(txMock.invoice.create,).not.toHaveBeenCalled();
  });

  // TEST 7
  it('should reject workspaces without one active free plan', async () => {
    txMock.subscription.findMany.mockResolvedValue([]);

    await expect(
      repository.processPaidInvoice(
        'event-1',
        data,
      ),
    ).rejects.toThrow(
      'Workspace is not eligible for upgrade',
    );

    expect(txMock.subscription.create,).not.toHaveBeenCalled();
  });
});