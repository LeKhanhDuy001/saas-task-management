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
import { StripeService } from '../../../stripe/stripe.service.js';
import { InvoicePaidService } from './invoice-paid.service.js';
import { INVOICE_PAID_REPOSITORY } from './invoice-paid.constants.js';

describe('InvoicePaidService', () => {
  let service: InvoicePaidService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = {
    findPendingEvents: vi.fn(),
    processPaidInvoice: vi.fn(),
    ignoreEvent: vi.fn(),
  };
  const stripeMock = {
    retrieveInvoice: vi.fn(),
    retrieveSubscription: vi.fn(),
  };
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const now = Math.floor(Date.now() / 1000,);
  const periodStart = now - 60;
  const periodEnd = now + 30 * 86400;
  const metadata = {
    workspaceId,
    planId,
  };
  const mockEvent = {
    id: 'event-1',
    providerEventId: 'evt_test_123',
    eventType: 'invoice.paid',
    payload: {
      livemode: false,
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_test_123',
          billing_reason: 'subscription_create',
        },
      },
    },
  };
  const mockInvoice = {
    id: 'in_test_123',
    livemode: false,
    status: 'paid',
    billing_reason: 'subscription_create',
    customer: 'cus_test_123',
    number: 'TEST-0001',
    amount_due: 999,
    amount_paid: 999,
    amount_remaining: 0,
    currency: 'usd',
    created: now,
    parent: {
      type: 'subscription_details',
      subscription_details: {
        subscription: 'sub_test_123',
        metadata,
      },
    },
    lines: {
      has_more: false,
      data: [
        {
          quantity: 1,
          amount: 999,
          currency: 'usd',
          pricing: {
            price_details: {
              price: 'price_test_pro',
            },
          },
          parent: {
            type: 'subscription_item_details',
            subscription_item_details: {
              subscription_item: 'si_test_123',
              proration: false,
            },
          },
          period: {
            start: periodStart,
            end: periodEnd,
          },
        },
      ],
    },
  };

  const mockSubscription = {
    id: 'sub_test_123',
    livemode: false,
    status: 'active',
    customer: 'cus_test_123',
    latest_invoice: 'in_test_123',
    cancel_at_period_end: false,
    metadata,
    items: {
      has_more: false,
      data: [
        {
          id: 'si_test_123',
          quantity: 1,
          current_period_start: periodStart,
          current_period_end: periodEnd,
          price: {
            id: 'price_test_pro',
            currency: 'usd',
            unit_amount: 999,
            recurring: {
              interval: 'month',
              interval_count: 1,
            },
          },
        },
      ],
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    repositoryMock.findPendingEvents
      .mockResolvedValue([
        structuredClone(mockEvent),
      ]);
    repositoryMock.processPaidInvoice.mockResolvedValue(true);
    repositoryMock.ignoreEvent.mockResolvedValue(true);
    stripeMock.retrieveInvoice
      .mockResolvedValue(
        structuredClone(mockInvoice),
      );
    stripeMock.retrieveSubscription
      .mockResolvedValue(
        structuredClone(mockSubscription),
      );

    moduleRef =
      await Test.createTestingModule({
        providers: [
          InvoicePaidService,

          {
            provide: INVOICE_PAID_REPOSITORY,
            useValue: repositoryMock,
          },
          {
            provide: StripeService,
            useValue: stripeMock,
          },
        ],
      }).compile();

    service = moduleRef.get(InvoicePaidService);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should verify invoice and activate subscription', async () => {
    const result = await service.processPendingEvents();
    expect(
      stripeMock.retrieveInvoice,
    ).toHaveBeenCalledWith(
      'in_test_123',
    );

    expect(
      stripeMock.retrieveSubscription,
    ).toHaveBeenCalledWith(
      'sub_test_123',
    );

    expect(
      repositoryMock.processPaidInvoice,
    ).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        workspaceId,
        planId,
        stripeInvoiceId: 'in_test_123',
        stripeSubscriptionId: 'sub_test_123',
        stripePriceId: 'price_test_pro',
        amountPaid: 999,
      }),
    );
    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
  });

  // TEST 2
  it('should ignore unrelated subscriptions', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        metadata: {},
      });

    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        parent: {
          ...mockInvoice.parent,
          subscription_details: {
            subscription: 'sub_test_123',
            metadata: {},
          },
        },
      });

    const result = await service.processPendingEvents();
    expect(result.ignored).toBe(1);
    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });

  // TEST 3
  it('should reject unpaid invoices', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        status: 'open',
      });

    const result = await service.processPendingEvents();
    expect(result.failed).toBe(1);
    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });

  // TEST 4
  it('should reject inactive subscriptions', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        status: 'canceled',
      });

    const result = await service.processPendingEvents();
    expect(result.failed).toBe(1);
    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject incorrect invoice prices', async () => {
    const invoice = structuredClone(mockInvoice,);

    invoice.lines.data[0]!
      .pricing.price_details.price =
      'price_incorrect';

    stripeMock.retrieveInvoice.mockResolvedValue(invoice);
    const result = await service.processPendingEvents();

    expect(result.failed).toBe(1);
    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should reject incorrect payment amounts', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        amount_paid: 100,
      });

    const result = await service.processPendingEvents();

    expect(result.failed).toBe(1);
    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });

  // TEST 7
  it('should reject stale invoices', async () => {
    stripeMock.retrieveSubscription
      .mockResolvedValue({
        ...mockSubscription,
        latest_invoice: 'in_newer_invoice',
      });

    const result = await service.processPendingEvents();

    expect(result.failed).toBe(1);
    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });

  // TEST 8
  it('should verify a paid renewal invoice', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        billing_reason: 'subscription_cycle',
      });

    const result = await service.processPendingEvents();

    expect(
      repositoryMock.processPaidInvoice,
    ).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        workspaceId,
        planId,
        billingReason: 'subscription_cycle',
        stripeSubscriptionId: 'sub_test_123',
        amountPaid: 999,
      }),
    );

    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
  });

  // TEST 9
  it('should ignore unsupported invoice billing reasons', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        billing_reason: 'subscription_update',
      });

    const result = await service.processPendingEvents();

    expect(result.ignored).toBe(1);
    expect(
      repositoryMock.ignoreEvent,
    ).toHaveBeenCalledWith(
      'event-1',
    );

    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });

  // TEST 10
  it('should reject renewal invoices with mismatched billing periods', async () => {
    const invoice = structuredClone(mockInvoice,);

    invoice.billing_reason = 'subscription_cycle';
    invoice.lines.data[0]!.period.end += 86400;
    stripeMock.retrieveInvoice.mockResolvedValue(invoice);
    const result = await service.processPendingEvents();

    expect(result.failed).toBe(1);
    expect(repositoryMock.processPaidInvoice,).not.toHaveBeenCalled();
  });
});