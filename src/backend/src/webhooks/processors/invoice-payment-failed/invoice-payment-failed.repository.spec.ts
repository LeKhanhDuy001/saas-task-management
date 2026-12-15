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
import { InvoicePaymentFailedRepository, } from './invoice-payment-failed.repository.js';
import type { FailedInvoiceData, } from './invoice-payment-failed-repository.interface.js';

describe('InvoicePaymentFailedRepository', () => {
  let repository: InvoicePaymentFailedRepository;
  let moduleRef: TestingModule | undefined;
  const txMock = {
    webhookEvent: {
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    subscription: {
      findUnique: vi.fn(),
    },
    workspace: {
      findUnique: vi.fn(),
    },
    invoice: {
      createMany: vi.fn(),
      findUnique: vi.fn(),
    },
  };
  const prismaMock = {
    $transaction: vi.fn(),
    webhookEvent: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
  };
  const data: FailedInvoiceData = {
    workspaceId: 'workspace-1',
    planId: 'plan-pro',
    stripeCustomerId: 'cus_test_123',
    stripeSubscriptionId: 'sub_test_123',
    stripeInvoiceId: 'in_test_123',
    stripePriceId: 'price_test_pro',
    invoiceNumber: 'TEST-0002',
    billingReason: 'subscription_cycle',
    amountDue: 999,
    currency: 'usd',
    periodStart: new Date(),
    periodEnd: new Date(Date.now() + 30 * 86400000),
    issuedAt: new Date(),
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

    txMock.webhookEvent.updateMany.mockResolvedValue({count: 1,});
    txMock.subscription.findUnique
      .mockResolvedValue({
        id: 'subscription-pro',
        workspaceId: data.workspaceId,
        planId: data.planId,
        plan: {stripePriceId: data.stripePriceId,},
      });

    txMock.workspace.findUnique
      .mockResolvedValue({
        stripeCustomerId:
          data.stripeCustomerId,
      });
    txMock.invoice.createMany
      .mockResolvedValue({
        count: 1,
      });
    txMock.invoice.findUnique
      .mockResolvedValue({
        subscriptionId: 'subscription-pro',
        status: 'open',
      });

    moduleRef =
      await Test.createTestingModule({
        providers: [
          InvoicePaymentFailedRepository,
          {
            provide: PrismaService,
            useValue: prismaMock,
          },
        ],
      }).compile();

    repository = moduleRef.get(InvoicePaymentFailedRepository,);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should find pending payment failure events', async () => {
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);
    await repository.findPendingEvents(20);
    expect(
      prismaMock.webhookEvent.findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'received',
          eventType: 'invoice.payment_failed',
        },
        take: 20,
      }),
    );
  });

  // TEST 2
  it('should save an open renewal invoice', async () => {
    const result =
      await repository.processFailedInvoice(
        'event-1',
        data,
      );

    expect(
      txMock.invoice.createMany,
    ).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          subscriptionId: 'subscription-pro',
          stripeInvoiceId: data.stripeInvoiceId,
          amountDue: '9.99',
          currency: 'USD',
          status: 'open',
        }),
      ],
      skipDuplicates: true,
    });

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
  it('should not create invoices for failed initial checkout', async () => {
    const result =
      await repository.processFailedInvoice(
        'event-1',
        {
          ...data,
          billingReason: 'subscription_create',
        },
      );

    expect(txMock.invoice.createMany,).not.toHaveBeenCalled();
    expect(txMock.subscription.findUnique,).not.toHaveBeenCalled();
    expect(result).toBe(true);
  });

  // TEST 4
  it('should skip already claimed events', async () => {
    txMock.webhookEvent.updateMany.mockResolvedValue({count: 0,});
    const result =
      await repository.processFailedInvoice(
        'event-1',
        data,
      );
    expect(result).toBe(false);
    expect(txMock.invoice.createMany,).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject unknown local subscriptions', async () => {
    txMock.subscription.findUnique.mockResolvedValue(null);

    await expect(
      repository.processFailedInvoice(
        'event-1',
        data,
      ),
    ).rejects.toThrow(
      'Local subscription not found',
    );
    expect(txMock.invoice.createMany,).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should reject mismatched customers', async () => {
    txMock.workspace.findUnique
      .mockResolvedValue({
        stripeCustomerId:
          'cus_incorrect',
      });

    await expect(
      repository.processFailedInvoice(
        'event-1',
        data,
      ),
    ).rejects.toThrow(
      'Stripe customer mismatch',
    );

    expect(txMock.invoice.createMany,).not.toHaveBeenCalled();
  });

  // TEST 7
  it('should not overwrite an existing paid invoice', async () => {
    txMock.invoice.createMany
      .mockResolvedValue({
        count: 0,
      });

    txMock.invoice.findUnique
      .mockResolvedValue({
        subscriptionId: 'subscription-pro',
        status: 'paid',
      });

    const result =
      await repository.processFailedInvoice(
        'event-1',
        data,
      );

    expect(
      txMock.invoice.createMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
      }),
    );

    expect(result).toBe(true);
  });
});