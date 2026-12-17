import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { InvoicePaidService } from './invoice-paid.service.js';
import { INVOICE_PAID_REPOSITORY } from './invoice-paid.constants.js';

describe('InvoicePaidService', () => {
  let service: InvoicePaidService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = { findPendingEvents: vi.fn(), processPaidInvoice: vi.fn(), ignoreEvent: vi.fn() };
  const stripeMock = { retrieveInvoice: vi.fn(), retrieveSubscription: vi.fn() };
  const retryMock = { recordFailure: vi.fn() };
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const now = new Date('2026-12-15T08:00:00.000Z');
  const start = Math.floor(now.getTime() / 1000) - 86_400;
  const end = start + 30 * 86_400;
  const mockEvent = {
    id: 'event-1', providerEventId: 'evt_test_123', eventType: 'invoice.paid', attemptCount: 0,
    payload: { id: 'evt_test_123', livemode: false, type: 'invoice.paid', data: { object: { id: 'in_test_123' } } },
  };
  const mockInvoice = {
    id: 'in_test_123', object: 'invoice', livemode: false, status: 'paid', billing_reason: 'subscription_create',
    number: 'TEST-0001', customer: 'cus_test_123', currency: 'usd', amount_due: 999,
    amount_paid: 999, amount_remaining: 0, created: start,
    parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_test_123', metadata: { workspaceId, planId } } },
    lines: {
      has_more: false,
      data: [{
        id: 'il_test_123', quantity: 1, amount: 999, currency: 'usd',
        pricing: { type: 'price_details', price_details: { price: 'price_test_pro' } },
        parent: { type: 'subscription_item_details', subscription_item_details: { subscription_item: 'si_test_123', proration: false } },
        period: { start, end },
      }],
    },
  };
  const mockSubscription = {
    id: 'sub_test_123', object: 'subscription', livemode: false, status: 'active',
    latest_invoice: 'in_test_123', customer: 'cus_test_123', metadata: { workspaceId, planId }, cancel_at_period_end: false, cancel_at: null,
    items: {
      has_more: false,
      data: [{
        id: 'si_test_123', quantity: 1, current_period_start: start, current_period_end: end,
        price: { id: 'price_test_pro', currency: 'usd', unit_amount: 999, recurring: { interval: 'month', interval_count: 1 } },
      }],
    },
  };
  const expectedData = {
    workspaceId, planId, stripeCustomerId: 'cus_test_123', stripeSubscriptionId: 'sub_test_123',
    stripePriceId: 'price_test_pro', stripeInvoiceId: 'in_test_123', invoiceNumber: 'TEST-0001',
    billingReason: 'subscription_create', amountDue: 999, amountPaid: 999, unitAmount: 999, currency: 'usd',
    periodStart: new Date(start * 1000), periodEnd: new Date(end * 1000), issuedAt: new Date(start * 1000), cancelAtPeriodEnd: false,
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    repositoryMock.findPendingEvents.mockResolvedValue([structuredClone(mockEvent)]);
    repositoryMock.processPaidInvoice.mockResolvedValue(true);
    repositoryMock.ignoreEvent.mockResolvedValue(true);
    stripeMock.retrieveInvoice.mockResolvedValue(structuredClone(mockInvoice));
    stripeMock.retrieveSubscription.mockResolvedValue(structuredClone(mockSubscription));
    retryMock.recordFailure.mockResolvedValue(true);
    moduleRef = await Test.createTestingModule({
      providers: [
        InvoicePaidService,
        { provide: INVOICE_PAID_REPOSITORY, useValue: repositoryMock },
        { provide: StripeService, useValue: stripeMock },
        { provide: WebhookRetryService, useValue: retryMock },
      ],
    }).compile();
    service = moduleRef.get(InvoicePaidService);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
    vi.useRealTimers();
  });

  it('should verify invoice and activate subscription', async () => {
    const result = await service.processPendingEvents();
    expect(repositoryMock.findPendingEvents).toHaveBeenCalledWith(20);
    expect(stripeMock.retrieveInvoice).toHaveBeenCalledWith('in_test_123');
    expect(stripeMock.retrieveSubscription).toHaveBeenCalledWith('sub_test_123');
    expect(repositoryMock.processPaidInvoice).toHaveBeenCalledWith('event-1', expectedData, 0);
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
    expect(result).toEqual({ total: 1, processed: 1, ignored: 0, skipped: 0, failed: 0 });
  });

  it('should preserve scheduled cancellation in flexible billing mode for initial invoices', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({
      ...mockSubscription,
      cancel_at_period_end: false,
      cancel_at: end,
    });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processPaidInvoice).toHaveBeenCalledWith(
      'event-1', { ...expectedData, cancelAtPeriodEnd: true }, 0,
    );
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });

  it('should preserve scheduled cancellation in flexible billing mode for renewal invoices', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, billing_reason: 'subscription_cycle' });
    stripeMock.retrieveSubscription.mockResolvedValue({
      ...mockSubscription,
      cancel_at_period_end: false,
      cancel_at: end,
    });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processPaidInvoice).toHaveBeenCalledWith(
      'event-1', { ...expectedData, billingReason: 'subscription_cycle', cancelAtPeriodEnd: true }, 0,
    );
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });

  it('should not mistake a different cancellation date for cancellation at period end', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({
      ...mockSubscription,
      cancel_at_period_end: false,
      cancel_at: end + 86_400,
    });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processPaidInvoice).toHaveBeenCalledWith('event-1', expectedData, 0);
  });

  it('should preserve the traditional cancellation at period end flag', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({
      ...mockSubscription,
      cancel_at_period_end: true,
      cancel_at: null,
    });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processPaidInvoice).toHaveBeenCalledWith(
      'event-1', { ...expectedData, cancelAtPeriodEnd: true }, 0,
    );
  });

  it('should ignore unrelated subscriptions', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, parent: { ...mockInvoice.parent, subscription_details: { subscription: 'sub_test_123', metadata: {} } } });
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, metadata: {} });
    const result = await service.processPendingEvents();
    expect(repositoryMock.ignoreEvent).toHaveBeenCalledWith('event-1', 0);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
    expect(result.ignored).toBe(1);
  });

  it('should reject unpaid invoices', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, status: 'open' });
    const result = await service.processPendingEvents();
    expect(result.failed).toBe(1);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 0 });
  });

  it('should reject inactive subscriptions', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, status: 'canceled' });
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
  });

  it('should reject incorrect invoice prices', async () => {
    const invoice = structuredClone(mockInvoice);
    invoice.lines.data[0]!.pricing.price_details.price = 'price_incorrect';
    stripeMock.retrieveInvoice.mockResolvedValue(invoice);
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
  });

  it('should reject incorrect payment amounts', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, amount_paid: 100 });
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
  });

  it('should reject stale invoices', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, latest_invoice: 'in_newer_invoice' });
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
  });

  it('should verify a paid renewal invoice', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, billing_reason: 'subscription_cycle' });
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processPaidInvoice).toHaveBeenCalledWith('event-1', { ...expectedData, billingReason: 'subscription_cycle' }, 2);
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });

  it('should ignore unsupported invoice billing reasons', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, billing_reason: 'subscription_update' });
    expect((await service.processPendingEvents()).ignored).toBe(1);
    expect(repositoryMock.ignoreEvent).toHaveBeenCalledWith('event-1', 0);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
  });

  it('should reject renewal invoices with mismatched billing periods', async () => {
    const invoice = structuredClone(mockInvoice);
    invoice.billing_reason = 'subscription_cycle';
    invoice.lines.data[0]!.period.end += 86_400;
    stripeMock.retrieveInvoice.mockResolvedValue(invoice);
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
  });

  it('should record retry information when invoice processing fails', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    stripeMock.retrieveInvoice.mockRejectedValue(new Error('Stripe unavailable'));
    const result = await service.processPendingEvents();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(repositoryMock.processPaidInvoice).not.toHaveBeenCalled();
    expect(result.failed).toBe(1);
    expect(result.processed).toBe(0);
  });

  it('should skip retry when the invoice event has changed concurrently', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    repositoryMock.processPaidInvoice.mockRejectedValue(new Error('Transaction failed'));
    retryMock.recordFailure.mockResolvedValue(false);
    const result = await service.processPendingEvents();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(result.skipped).toBe(1);
    expect(result.failed).toBe(0);
  });

  it('should propagate invoice retry persistence failures to the worker', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    stripeMock.retrieveInvoice.mockRejectedValue(new Error('Stripe unavailable'));
    retryMock.recordFailure.mockRejectedValue(new Error('Database unavailable'));
    await expect(service.processPendingEvents()).rejects.toThrow('Database unavailable');
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
  });
});
