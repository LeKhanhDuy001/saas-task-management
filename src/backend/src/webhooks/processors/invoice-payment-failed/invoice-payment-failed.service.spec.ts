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
import { InvoicePaymentFailedService, } from './invoice-payment-failed.service.js';
import { INVOICE_PAYMENT_FAILED_REPOSITORY, } from './invoice-payment-failed.constants.js';

describe('InvoicePaymentFailedService', () => {
  let service: InvoicePaymentFailedService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = {
    findPendingEvents: vi.fn(),
    processFailedInvoice: vi.fn(),
    ignoreEvent: vi.fn(),
  };
  const stripeMock = {retrieveInvoice: vi.fn(),};
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const now = Math.floor(Date.now() / 1000,);
  const mockEvent = {
    id: 'event-1',
    providerEventId: 'evt_test_123',
    eventType: 'invoice.payment_failed',
    payload: {
      livemode: false,
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_test_123',
        },
      },
    },
  };

  const mockInvoice = {
    id: 'in_test_123',
    livemode: false,
    status: 'open',
    billing_reason: 'subscription_cycle',
    customer: 'cus_test_123',
    number: 'TEST-0002',
    amount_due: 999,
    amount_remaining: 999,
    currency: 'usd',
    created: now,
    parent: {
      type: 'subscription_details',
      subscription_details: {
        subscription: 'sub_test_123',
        metadata: {
          workspaceId,
          planId,
        },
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
            start: now,
            end: now + 30 * 86400,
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
    repositoryMock.processFailedInvoice.mockResolvedValue(true);
    repositoryMock.ignoreEvent.mockResolvedValue(true);
    stripeMock.retrieveInvoice
      .mockResolvedValue(
        structuredClone(mockInvoice),
      );

    moduleRef =
      await Test.createTestingModule({
        providers: [
          InvoicePaymentFailedService,
          {
            provide: INVOICE_PAYMENT_FAILED_REPOSITORY,
            useValue: repositoryMock,
          },
          {
            provide: StripeService,
            useValue: stripeMock,
          },
        ],
      }).compile();

    service = moduleRef.get(InvoicePaymentFailedService,);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should process a failed renewal invoice', async () => {
    const result = await service.processPendingEvents();
    expect(
      stripeMock.retrieveInvoice,
    ).toHaveBeenCalledWith(
      'in_test_123',
    );

    expect(
      repositoryMock.processFailedInvoice,
    ).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        workspaceId,
        planId,
        stripeInvoiceId: 'in_test_123',
        stripeSubscriptionId: 'sub_test_123',
        billingReason: 'subscription_cycle',
        amountDue: 999,
      }),
    );

    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
  });

  // TEST 2
  it('should process failed initial checkout', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        billing_reason: 'subscription_create',
      });

    const result = await service.processPendingEvents();
    expect(
      repositoryMock.processFailedInvoice,
    ).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        billingReason: 'subscription_create',
      }),
    );
    expect(result.processed).toBe(1);
  });

  // TEST 3
  it('should ignore invoices that are already paid', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        status: 'paid',
        amount_remaining: 0,
      });

    const result = await service.processPendingEvents();
    expect(result.ignored).toBe(1);
    expect(
      repositoryMock.ignoreEvent,
    ).toHaveBeenCalledWith(
      'event-1',
    );

    expect(repositoryMock.processFailedInvoice,).not.toHaveBeenCalled();
  });

  // TEST 4
  it('should reject live mode invoices', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        livemode: true,
      });

    const result = await service.processPendingEvents();
    expect(result.failed).toBe(1);
    expect(repositoryMock.processFailedInvoice,).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject invalid invoice amounts', async () => {
    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...mockInvoice,
        amount_due: -100,
      });

    const result = await service.processPendingEvents();

    expect(result.failed).toBe(1);

    expect( repositoryMock.processFailedInvoice,).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should ignore unrelated invoice events', async () => {
    const invoice = structuredClone(mockInvoice,);

    stripeMock.retrieveInvoice
      .mockResolvedValue({
        ...invoice,
        parent: {
          ...invoice.parent,
          subscription_details: {
            ...invoice.parent
              .subscription_details,
            metadata: {},
          },
        },
      });

    const result = await service.processPendingEvents();

    expect(result.ignored).toBe(1);
    expect(repositoryMock.processFailedInvoice,).not.toHaveBeenCalled();
  });

  // TEST 7
  it('should handle Stripe API errors', async () => {
    stripeMock.retrieveInvoice
      .mockRejectedValue(
        new Error('Stripe unavailable'),
      );
    const result =await service.processPendingEvents();

    expect(result.failed).toBe(1);
    expect(repositoryMock.processFailedInvoice,).not.toHaveBeenCalled();
  });
});