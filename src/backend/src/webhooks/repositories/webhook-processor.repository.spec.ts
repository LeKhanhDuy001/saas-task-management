import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { WebhookProcessorRepository } from './webhook-processor.repository.js';

describe('WebhookProcessorRepository', () => {
  let repository: WebhookProcessorRepository;
  let moduleRef: TestingModule | undefined;

  const transactionMock = {
    webhookEvent: {
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    plan: {
      findUnique: vi.fn(),
    },
    workspace: {
      updateMany: vi.fn(),
    },
  };

  const prismaMock = {
    webhookEvent: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  const checkoutData = {
    workspaceId: 'workspace-1',
    planId: 'plan-pro',
    stripeCustomerId: 'cus_test_123',
    stripeSubscriptionId: 'sub_test_123',
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    prismaMock.$transaction.mockImplementation(
      async (
        callback: (tx: typeof transactionMock) => Promise<unknown>,
      ) => callback(transactionMock),
    );

    transactionMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    transactionMock.plan.findUnique.mockResolvedValue({
      name: 'Pro',
      billingCycle: 'monthly',
      stripePriceId: 'price_test_pro',
      isActive: true,
    });
    transactionMock.workspace.updateMany.mockResolvedValue({ count: 1 });

    moduleRef = await Test.createTestingModule({
      providers: [
        WebhookProcessorRepository,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    repository = moduleRef.get(WebhookProcessorRepository);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should be defined', () => {
    expect(repository).toBeDefined();
  });

  // TEST 2
  it('should find pending checkout events', async () => {
    prismaMock.webhookEvent.findMany.mockResolvedValue([]);

    const result = await repository.findPendingCheckoutEvents(20);

    expect(prismaMock.webhookEvent.findMany).toHaveBeenCalledWith({
      where: {
        status: 'received',
        eventType: 'checkout.session.completed',
        attemptCount: {
          lt: 8,
        },
        OR: [
          { nextRetryAt: null },
          {
            nextRetryAt: {
              lte: expect.any(Date),
            },
          },
        ],
      },
      orderBy: [
        { receivedAt: 'asc' },
        { id: 'asc' },
      ],
      take: 20,
      select: {
        id: true,
        providerEventId: true,
        eventType: true,
        payload: true,
        attemptCount: true,
      },
    });
    expect(result).toEqual([]);
  });

  // TEST 3
  it('should process checkout inside transaction', async () => {
    const result = await repository.processCheckoutCompleted(
      'event-1',
      checkoutData,
      0,
    );

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(transactionMock.webhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'event-1',
        status: 'received',
        eventType: 'checkout.session.completed',
        attemptCount: {
          equals: 0,
          lt: 8,
        },
        OR: [
          { nextRetryAt: null },
          {
            nextRetryAt: {
              lte: expect.any(Date),
            },
          },
        ],
      },
      data: {
        status: 'processing',
        attemptCount: {
          increment: 1,
        },
        lastAttemptAt: expect.any(Date),
        nextRetryAt: null,
      },
    });

    expect(transactionMock.workspace.updateMany).toHaveBeenCalledWith({
      where: {
        id: checkoutData.workspaceId,
        OR: [
          { stripeCustomerId: null },
          { stripeCustomerId: checkoutData.stripeCustomerId },
        ],
      },
      data: {
        stripeCustomerId: checkoutData.stripeCustomerId,
      },
    });

    expect(transactionMock.webhookEvent.update).toHaveBeenCalledWith({
      where: {
        id: 'event-1',
      },
      data: {
        status: 'processed',
        processedAt: expect.any(Date),
        errorMessage: null,
      },
    });
    expect(result).toBe(true);
  });

  // TEST 4
  it('should skip an already claimed event', async () => {
    transactionMock.webhookEvent.updateMany.mockResolvedValue({ count: 0 });

    const result = await repository.processCheckoutCompleted(
      'event-1',
      checkoutData,
      0,
    );

    expect(result).toBe(false);
    expect(transactionMock.workspace.updateMany).not.toHaveBeenCalled();
    expect(transactionMock.webhookEvent.update).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject invalid checkout plans', async () => {
    transactionMock.plan.findUnique.mockResolvedValue(null);

    await expect(
      repository.processCheckoutCompleted('event-1', checkoutData, 0),
    ).rejects.toThrow('Invalid plan for Stripe checkout event');

    expect(transactionMock.workspace.updateMany).not.toHaveBeenCalled();
    expect(transactionMock.webhookEvent.update).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should reject conflicting Stripe customers', async () => {
    transactionMock.workspace.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      repository.processCheckoutCompleted('event-1', checkoutData, 0),
    ).rejects.toThrow('Workspace not found or Stripe customer mismatch');

    expect(transactionMock.webhookEvent.update).not.toHaveBeenCalled();
  });

  // TEST 7
  it('should ignore unrelated checkout events', async () => {
    prismaMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });

    const result = await repository.ignoreCheckoutEvent('event-1', 0);

    expect(prismaMock.webhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'event-1',
        status: 'received',
        eventType: 'checkout.session.completed',
        attemptCount: {
          equals: 0,
          lt: 8,
        },
        OR: [
          { nextRetryAt: null },
          {
            nextRetryAt: {
              lte: expect.any(Date),
            },
          },
        ],
      },
      data: {
        status: 'ignored',
        attemptCount: {
          increment: 1,
        },
        lastAttemptAt: expect.any(Date),
        nextRetryAt: null,
        processedAt: expect.any(Date),
        errorMessage: null,
      },
    });
    expect(result).toBe(true);
  });
});
