import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi, } from 'vitest';
import type { TestingModule, } from '@nestjs/testing';
import { BillingService } from './billing.service.js';
import { BILLING_REPOSITORY } from './billing.constants.js';
import { StripeService } from '../stripe/stripe.service.js';

describe('BillingService', () => {
  let service: BillingService;
  let moduleRef: TestingModule;

  const repositoryMock = {
    findWorkspace: vi.fn(),
    findPlan: vi.fn(),
    findActiveSubscriptions: vi.fn(),
    hasBlockingStripeSubscription: vi.fn(),
  };

  const stripeMock = {
    retrievePrice: vi.fn(),
    createCheckoutSession: vi.fn(),
    retrieveCheckoutSession: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubEnv(
      'APP_WEB_URL',
      'http://localhost:5173',
    );

    repositoryMock.findWorkspace
      .mockResolvedValue({
        id: 'workspace-1',
        ownerId: 'user-1',
        stripeCustomerId: null,
      });

    repositoryMock.findPlan
      .mockResolvedValue({
        id: 'plan-pro',
        name: 'Pro',
        price: '9.99',
        billingCycle: 'monthly',
        stripePriceId: 'price_test_pro',
        isActive: true,
      });

    repositoryMock.findActiveSubscriptions
      .mockResolvedValue([
        {
          id: 'subscription-free',
          planId: 'plan-free',
          status: 'active',
          stripeSubscriptionId: null,
          plan: {
            name: 'Free',
          },
        },
      ]);

    repositoryMock.hasBlockingStripeSubscription.mockResolvedValue(false);

    stripeMock.retrievePrice
      .mockResolvedValue({
        active: true,
        livemode: false,
        currency: 'usd',
        unit_amount: 999,

        recurring: {
          interval: 'month',
          interval_count: 1,
        },
      });

    stripeMock.createCheckoutSession.mockResolvedValue({id: 'cs_test_example',});

    stripeMock.retrieveCheckoutSession
      .mockResolvedValue({
        status: 'open',
        livemode: false,

        expires_at:
          Math.floor(Date.now() / 1000) + 3600,

        url: 'https://checkout.stripe.com/test',
      });

    moduleRef = await Test.createTestingModule({
      providers: [
        BillingService,
        {
          provide: BILLING_REPOSITORY,
          useValue: repositoryMock,
        },
        {
          provide: StripeService,
          useValue: stripeMock,
        },
      ],
    }).compile();

    service = moduleRef.get(BillingService);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await moduleRef.close();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should create a checkout session', async () => {
    const result =
      await service.createCheckoutSession(
        'workspace-1',
        'plan-pro',
        'user-1',
      );

    expect(result).toEqual({
      checkoutUrl:
        'https://checkout.stripe.com/test',
    });

    expect(stripeMock.createCheckoutSession,).toHaveBeenCalledTimes(1);
  });

  it('should reject non-owner users', async () => {
    await expect(
      service.createCheckoutSession(
        'workspace-1',
        'plan-pro',
        'user-2',
      ),
    ).rejects.toThrow('Only workspace owner can upgrade plan',);

    expect(stripeMock.createCheckoutSession,).not.toHaveBeenCalled();
  });

  it('should reject missing plans', async () => {
    repositoryMock.findPlan.mockResolvedValue(null);

    await expect(
      service.createCheckoutSession(
        'workspace-1',
        'plan-pro',
        'user-1',
      ),
    ).rejects.toThrow('Active plan not found',);
  });

  it('should reject existing Stripe subscriptions', async () => {
    repositoryMock.hasBlockingStripeSubscription.mockResolvedValue(true);

    await expect(
      service.createCheckoutSession(
        'workspace-1',
        'plan-pro',
        'user-1',
      ),
    ).rejects.toThrow('Workspace already has an existing Stripe subscription',);

    expect(stripeMock.createCheckoutSession,).not.toHaveBeenCalled();
  });

  it('should reject mismatched Stripe prices', async () => {
    stripeMock.retrievePrice
      .mockResolvedValue({
        active: true,
        livemode: false,
        currency: 'usd',
        unit_amount: 1999,

        recurring: {
          interval: 'month',
          interval_count: 1,
        },
      });

    await expect(
      service.createCheckoutSession(
        'workspace-1',
        'plan-pro',
        'user-1',
      ),
    ).rejects.toThrow('Stripe price configuration mismatch',);

    expect(stripeMock.createCheckoutSession,).not.toHaveBeenCalled();
  });

  it('should reject expired checkout sessions', async () => {
    stripeMock.retrieveCheckoutSession
      .mockResolvedValue({
        status: 'expired',
        url: null,
        livemode: false,
        expires_at: 1,
      });

    await expect(
      service.createCheckoutSession(
        'workspace-1',
        'plan-pro',
        'user-1',
      ),
    ).rejects.toThrow('Checkout session is no longer available',);
  });
});