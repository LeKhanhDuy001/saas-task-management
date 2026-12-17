import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripeService } from '../stripe/stripe.service.js';
import { PaymentsService } from './payments.service.js';
import { PAYMENT_REPOSITORY } from './repositories/payment-repository.interface.js';

describe('PaymentsService', () => {
  let service: PaymentsService;
  let moduleRef: TestingModule | undefined;
  const repository = { listForOwner: vi.fn(), findInvoiceForOwner: vi.fn(), saveVerifiedPayments: vi.fn() };
  const stripe = { listPaidInvoicePayments: vi.fn() };
  const paidAt = new Date('2026-12-15T00:00:00Z');
  const invoice = { id: 'invoice-1', stripeInvoiceId: 'in_test_1', amountDue: '9.99', currency: 'USD', status: 'paid' };
  const providerPayment = {
    id: 'inpay_test_1', invoice: 'in_test_1', amount_paid: 999, currency: 'usd',
    livemode: false, status: 'paid', status_transitions: { paid_at: paidAt.getTime() / 1000 },
  };
  const row = {
    id: 'payment-1', invoiceId: 'invoice-1', providerPaymentId: providerPayment.id,
    amount: '9.99', currency: 'USD', status: 'paid', paidAt, createdAt: paidAt,
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    repository.listForOwner.mockResolvedValue([row]);
    repository.findInvoiceForOwner.mockResolvedValue(invoice);
    repository.saveVerifiedPayments.mockResolvedValue([row]);
    stripe.listPaidInvoicePayments.mockResolvedValue({ has_more: false, data: [providerPayment] });
    moduleRef = await Test.createTestingModule({ providers: [
      PaymentsService,
      { provide: PAYMENT_REPOSITORY, useValue: repository },
      { provide: StripeService, useValue: stripe },
    ] }).compile();
    service = moduleRef.get(PaymentsService);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should list scoped payments with exact amounts and ISO dates', async () => {
    expect(await service.list('workspace-1', 'user-1', 'invoice-1')).toEqual({
      items: [{ ...row, paidAt: paidAt.toISOString(), createdAt: paidAt.toISOString() }],
    });
    expect(repository.listForOwner).toHaveBeenCalledWith('workspace-1', 'user-1', 'invoice-1');
    expect(stripe.listPaidInvoicePayments).not.toHaveBeenCalled();
  });

  it('should reject missing authentication', async () => {
    await expect(service.synchronize('workspace-1', '', 'invoice-1')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.findInvoiceForOwner).not.toHaveBeenCalled();
  });

  it('should reject unauthorized or missing invoices before querying Stripe', async () => {
    repository.findInvoiceForOwner.mockResolvedValue(null);
    await expect(service.synchronize('workspace-1', 'user-1', 'invoice-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(stripe.listPaidInvoicePayments).not.toHaveBeenCalled();
  });

  it('should synchronize verified Stripe allocations without creating a charge', async () => {
    const result = await service.synchronize('workspace-1', 'user-1', 'invoice-1');
    expect(stripe.listPaidInvoicePayments).toHaveBeenCalledWith('in_test_1');
    expect(repository.saveVerifiedPayments).toHaveBeenCalledWith('workspace-1', 'user-1', invoice, [{
      providerPaymentId: 'inpay_test_1', amount: '9.99', currency: 'USD', status: 'paid', paidAt,
    }]);
    expect(result.items).toHaveLength(1);
  });

  it('should reject unpaid invoices before querying Stripe', async () => {
    repository.findInvoiceForOwner.mockResolvedValue({ ...invoice, status: 'open' });
    await expect(service.synchronize('workspace-1', 'user-1', 'invoice-1')).rejects.toBeInstanceOf(ConflictException);
    expect(stripe.listPaidInvoicePayments).not.toHaveBeenCalled();
  });

  it('should reject mismatched amounts instead of inventing a payment', async () => {
    stripe.listPaidInvoicePayments.mockResolvedValue({ has_more: false, data: [{ ...providerPayment, amount_paid: 500 }] });
    await expect(service.synchronize('workspace-1', 'user-1', 'invoice-1')).rejects.toThrow('Stripe payments do not match invoice amount');
    expect(repository.saveVerifiedPayments).not.toHaveBeenCalled();
  });

  it('should reject live-mode and foreign-invoice payment records', async () => {
    stripe.listPaidInvoicePayments.mockResolvedValue({ has_more: false, data: [{ ...providerPayment, livemode: true }] });
    await expect(service.synchronize('workspace-1', 'user-1', 'invoice-1')).rejects.toThrow('Invalid Stripe invoice payment');
    stripe.listPaidInvoicePayments.mockResolvedValue({ has_more: false, data: [{ ...providerPayment, invoice: 'in_other' }] });
    await expect(service.synchronize('workspace-1', 'user-1', 'invoice-1')).rejects.toThrow('Invalid Stripe invoice payment');
    expect(repository.saveVerifiedPayments).not.toHaveBeenCalled();
  });

  it('should not persist a truncated payment list', async () => {
    stripe.listPaidInvoicePayments.mockResolvedValue({ has_more: true, data: [providerPayment] });
    await expect(service.synchronize('workspace-1', 'user-1', 'invoice-1')).rejects.toThrow('Incomplete Stripe payment reconciliation');
    expect(repository.saveVerifiedPayments).not.toHaveBeenCalled();
  });

  it('should map Stripe read failures to service unavailable', async () => {
    stripe.listPaidInvoicePayments.mockRejectedValue(new Error('Stripe unavailable'));
    await expect(service.synchronize('workspace-1', 'user-1', 'invoice-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(repository.saveVerifiedPayments).not.toHaveBeenCalled();
  });

  it('should support multiple Stripe invoice payments with exact totals', async () => {
    stripe.listPaidInvoicePayments.mockResolvedValue({ has_more: false, data: [
      { ...providerPayment, amount_paid: 400 },
      { ...providerPayment, id: 'inpay_test_2', amount_paid: 599 },
    ] });
    await service.synchronize('workspace-1', 'user-1', 'invoice-1');
    expect(repository.saveVerifiedPayments).toHaveBeenCalledWith('workspace-1', 'user-1', invoice, [
      expect.objectContaining({ providerPaymentId: 'inpay_test_1', amount: '4.00' }),
      expect.objectContaining({ providerPaymentId: 'inpay_test_2', amount: '5.99' }),
    ]);
  });
});
