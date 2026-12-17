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
import { BillingRepository } from './billing.repository.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('BillingRepository', () => {
  let repository: BillingRepository;
  let moduleRef: TestingModule;
  const prismaMock = {
    workspace: {
      findUnique: vi.fn(),
    },
    plan: {
      findUnique: vi.fn(),
    },
    subscription: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    moduleRef = await Test.createTestingModule({
      providers: [
        BillingRepository,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    repository = moduleRef.get<BillingRepository>(BillingRepository,);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  // ==================================================
  // TEST 1: KHỞI TẠO REPOSITORY
  // ==================================================

  it('should be defined', () => {expect(repository).toBeDefined();});

  // ==================================================
  // TEST 2: TÌM WORKSPACE
  // ==================================================

  it('should find workspace by id', async () => {
    const mockWorkspace = {
      id: 'workspace-1',
      ownerId: 'user-1',
      stripeCustomerId: 'cus_test_customer',
    };

    prismaMock.workspace.findUnique.mockResolvedValue(mockWorkspace);

    const result = await repository.findWorkspace('workspace-1',);

    expect(
      prismaMock.workspace.findUnique,
    ).toHaveBeenCalledWith({
      where: {
        id: 'workspace-1',
      },

      select: {
        id: true,
        ownerId: true,
        stripeCustomerId: true,
      },
    });

    expect(result).toEqual(mockWorkspace);
  });

  // ==================================================
  // TEST 3: WORKSPACE KHÔNG TỒN TẠI
  // ==================================================

  it('should return null when workspace does not exist', async () => {
    prismaMock.workspace.findUnique.mockResolvedValue(null);
    const result = await repository.findWorkspace('invalid-workspace',);
    expect(result).toBeNull();
  });

  // ==================================================
  // TEST 4: TÌM PLAN VÀ CHUYỂN DECIMAL THÀNH STRING
  // ==================================================

  it('should find plan and convert price to string', async () => {
    const mockDecimal = {toString: vi.fn().mockReturnValue('9.99'),};

    const mockPlan = {
      id: 'plan-pro',
      name: 'Pro',
      price: mockDecimal,
      billingCycle: 'monthly',
      stripePriceId: 'price_test_pro',
      isActive: true,
    };

    prismaMock.plan.findUnique.mockResolvedValue(mockPlan);

    const result = await repository.findPlan('plan-pro');

    expect(
      prismaMock.plan.findUnique,
    ).toHaveBeenCalledWith({
      where: {
        id: 'plan-pro',
      },

      select: {
        id: true,
        name: true,
        price: true,
        billingCycle: true,
        stripePriceId: true,
        isActive: true,
      },
    });

    expect(mockDecimal.toString,).toHaveBeenCalledTimes(1);

    expect(result).toEqual({
      id: 'plan-pro',
      name: 'Pro',
      price: '9.99',
      billingCycle: 'monthly',
      stripePriceId: 'price_test_pro',
      isActive: true,
    });
  });

  // ==================================================
  // TEST 5: PLAN KHÔNG TỒN TẠI
  // ==================================================

  it('should return null when plan does not exist', async () => {
    prismaMock.plan.findUnique.mockResolvedValue(null);
    const result = await repository.findPlan('invalid-plan',);
    expect(result).toBeNull();
  });

  // ==================================================
  // TEST 6: TÌM SUBSCRIPTION ĐANG HOẠT ĐỘNG
  // ==================================================

  it('should find active and trialing subscriptions', async () => {
    const mockSubscriptions = [
      {
        id: 'subscription-1',
        planId: 'plan-free',
        status: 'active',
        stripeSubscriptionId: null,
        plan: {name: 'Free',},
      },
    ];

    prismaMock.subscription.findMany.mockResolvedValue(mockSubscriptions);
    const result = await repository.findActiveSubscriptions('workspace-1',);

    expect(
      prismaMock.subscription.findMany,
    ).toHaveBeenCalledWith({
      where: {
        workspaceId: 'workspace-1',
        status: {
          in: ['active', 'trialing'],
        },
      },
      select: {
        id: true,
        planId: true,
        status: true,
        stripeSubscriptionId: true,
        plan: {
          select: {
            name: true,
          },
        },
      },
    });

    expect(result).toEqual(mockSubscriptions,);
  });

  // ==================================================
  // TEST 7: KHÔNG CÓ SUBSCRIPTION ĐANG HOẠT ĐỘNG
  // ==================================================

  it('should return empty array when no active subscriptions exist', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([]);
    const result = await repository.findActiveSubscriptions('workspace-1',);
    expect(result).toEqual([]);
  });

  // ==================================================
  // TEST 8: ĐÃ CÓ STRIPE SUBSCRIPTION
  // ==================================================

  it('should return true when blocking Stripe subscription exists', async () => {
    prismaMock.subscription.findFirst.mockResolvedValue({id: 'subscription-pro',});

    const result = await repository.hasBlockingStripeSubscription('workspace-1',);

    expect(
      prismaMock.subscription.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        workspaceId: 'workspace-1',
        stripeSubscriptionId: {not: null,},
        status: {
          notIn: [
            'canceled',
            'incomplete_expired',
          ],
        },
      },
      select: {
        id: true,
      },
    });

    expect(result).toBe(true);
  });

  // ==================================================
  // TEST 9: CHƯA CÓ STRIPE SUBSCRIPTION
  // ==================================================

  it('should return false when no blocking Stripe subscription exists', async () => {
    prismaMock.subscription.findFirst.mockResolvedValue(null);

    const result = await repository.hasBlockingStripeSubscription('workspace-1',);

    expect(result).toBe(false);
  });
});