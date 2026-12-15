import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { InvoicePaymentFailedService } from './invoice-payment-failed.service.js';
import { INVOICE_PAYMENT_FAILED_REPOSITORY } from './invoice-payment-failed.constants.js';

describe('InvoicePaymentFailedService', () => {
  let service: InvoicePaymentFailedService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = { findPendingEvents: vi.fn(), processFailedInvoice: vi.fn(), ignoreEvent: vi.fn() };
  const stripeMock = { retrieveInvoice: vi.fn() };
  const retryMock = { recordFailure: vi.fn() };
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const mockInvoice = {
    id: 'in_test_123', object: 'invoice', livemode: false, status: 'open', billing_reason: 'subscription_cycle',
    customer: 'cus_test_123', number: 'TEST-1', amount_due: 999, amount_remaining: 999, currency: 'usd',
    created: 1797292800,
    parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_test_123', metadata: { workspaceId, planId } } },
    lines: { has_more: false, data: [{ quantity: 1, currency: 'usd', amount: 999,
      pricing: { price_details: { price: 'price_test_pro' } },
      parent: { type: 'subscription_item_details', subscription_item_details: { subscription_item: 'si_test_123', proration: false } },
      period: { start: 1797292800, end: 1799971200 },
    }] },
  };
  const mockEvent = { id: 'event-1', providerEventId: 'evt_test_123', eventType: 'invoice.payment_failed', attemptCount: 0,
    payload: { livemode: false, type: 'invoice.payment_failed', data: { object: { id: 'in_test_123' } } } };
  beforeEach(async () => {
    vi.resetAllMocks();
    repositoryMock.findPendingEvents.mockResolvedValue([structuredClone(mockEvent)]);
    repositoryMock.processFailedInvoice.mockResolvedValue(true);
    repositoryMock.ignoreEvent.mockResolvedValue(true);

    stripeMock.retrieveInvoice.mockResolvedValue(structuredClone(mockInvoice));
    retryMock.recordFailure.mockResolvedValue(true);
    moduleRef = await Test.createTestingModule({ providers: [
      InvoicePaymentFailedService,
      { provide: INVOICE_PAYMENT_FAILED_REPOSITORY, useValue: repositoryMock },
      { provide: StripeService, useValue: stripeMock },
      { provide: WebhookRetryService, useValue: retryMock },
    ] }).compile();
    service = moduleRef.get(InvoicePaymentFailedService);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });
  async function expectIgnored() {
    expect((await service.processPendingEvents()).ignored).toBe(1);
    expect(repositoryMock.ignoreEvent).toHaveBeenCalledWith('event-1', 0);
    expect(repositoryMock.processFailedInvoice).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  }
  async function expectFailed() {
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processFailedInvoice).not.toHaveBeenCalled();
    expect(repositoryMock.ignoreEvent).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 0 });
  }
  it('should process a failed renewal invoice', async () => {
    const result = await service.processPendingEvents();
    expect(stripeMock.retrieveInvoice).toHaveBeenCalledWith('in_test_123');
    expect(repositoryMock.processFailedInvoice).toHaveBeenCalledWith('event-1', {
      workspaceId, planId, stripeCustomerId: 'cus_test_123', stripeSubscriptionId: 'sub_test_123', stripeInvoiceId: 'in_test_123',
      stripePriceId: 'price_test_pro', invoiceNumber: 'TEST-1', billingReason: 'subscription_cycle', amountDue: 999, currency: 'usd',
      periodStart: new Date(mockInvoice.lines.data[0]!.period.start * 1000),
      periodEnd: new Date(mockInvoice.lines.data[0]!.period.end * 1000), issuedAt: new Date(mockInvoice.created * 1000),
    }, 0);
    expect(result).toEqual({ total: 1, processed: 1, ignored: 0, skipped: 0, failed: 0 });
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });
  it('should process failed initial checkout', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, billing_reason: 'subscription_create' });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processFailedInvoice).toHaveBeenCalledWith('event-1', expect.objectContaining({ billingReason: 'subscription_create' }), 0);
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });
  it('should ignore invoices that are already paid', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, status: 'paid', amount_remaining: 0 });
    await expectIgnored();
  });
  it('should reject live mode invoices', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, livemode: true });
    await expectFailed();
  });
  it('should reject invalid invoice amounts', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, amount_due: 0 });
    await expectFailed();
  });
  it('should ignore unrelated invoice events', async () => {
    stripeMock.retrieveInvoice.mockResolvedValue({ ...mockInvoice, parent: { ...mockInvoice.parent, subscription_details: { ...mockInvoice.parent.subscription_details, metadata: {} } } });
    await expectIgnored();
  });
  it('should handle Stripe API errors', async () => {
    stripeMock.retrieveInvoice.mockRejectedValue(new Error('Stripe unavailable'));
    await expectFailed();
  });
  // Retry integration: a real transient error, CAS conflict, and database persistence failure.
  it('should record retry information when Stripe API fails', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    stripeMock.retrieveInvoice.mockRejectedValue(new Error('Stripe unavailable'));
    const result = await service.processPendingEvents();
    expect(stripeMock.retrieveInvoice).toHaveBeenCalledWith('in_test_123');
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(repositoryMock.processFailedInvoice).not.toHaveBeenCalled();
    expect(result).toEqual({ total: 1, processed: 0, ignored: 0, skipped: 0, failed: 1 });
  });
  it('should skip retry when the event has changed concurrently', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    repositoryMock.processFailedInvoice.mockRejectedValue(new Error('Transaction rolled back'));
    retryMock.recordFailure.mockResolvedValue(false);
    const result = await service.processPendingEvents();
    expect(repositoryMock.processFailedInvoice).toHaveBeenCalledWith('event-1', expect.any(Object), 2);
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(result).toEqual({ total: 1, processed: 0, ignored: 0, skipped: 1, failed: 0 });
  });
  it('should propagate retry persistence failures to the worker', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    repositoryMock.processFailedInvoice.mockRejectedValue(new Error('Transaction rolled back'));
    retryMock.recordFailure.mockRejectedValue(new Error('Database unavailable'));
    await expect(service.processPendingEvents()).rejects.toThrow('Database unavailable');
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
  });
});
