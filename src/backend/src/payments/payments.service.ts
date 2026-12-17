import {
  ConflictException, Inject, Injectable, NotFoundException,
  ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { StripeService } from '../stripe/stripe.service.js';
import type { PaymentListResponseDto } from './dto/payment-response.dto.js';
import { PAYMENT_REPOSITORY } from './repositories/payment-repository.interface.js';
import type {
  IPaymentRepository, PaymentRecord, VerifiedPayment,
} from './repositories/payment-repository.interface.js';

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly repository: IPaymentRepository,
    private readonly stripeService: StripeService,
  ) {}

  private response(rows: PaymentRecord[]): PaymentListResponseDto {
    return { items: rows.map((row) => ({
      ...row, paidAt: row.paidAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(),
    })) };
  }

  async list(workspaceId: string, userId: string, invoiceId: string): Promise<PaymentListResponseDto> {
    if (!userId) throw new UnauthorizedException('Authentication required');
    const rows = await this.repository.listForOwner(workspaceId, userId, invoiceId);
    if (!rows) throw new NotFoundException('Invoice not found');
    return this.response(rows);
  }

  async synchronize(workspaceId: string, userId: string, invoiceId: string): Promise<PaymentListResponseDto> {
    if (!userId) throw new UnauthorizedException('Authentication required');
    const invoice = await this.repository.findInvoiceForOwner(workspaceId, userId, invoiceId);
    if (!invoice) throw new NotFoundException('Invoice not found');

    // Scope: the existing TaskFlow USD paid-subscription invoices only.
    if (invoice.status !== 'paid' || invoice.currency.toUpperCase() !== 'USD' ||
        !invoice.stripeInvoiceId?.startsWith('in_') || !/^\d{1,10}\.\d{2}$/.test(invoice.amountDue)) {
      throw new ConflictException('Invoice is not eligible for payment synchronization');
    }
    const expectedCents = Number(invoice.amountDue.replace('.', ''));
    if (!Number.isSafeInteger(expectedCents) || expectedCents <= 0) {
      throw new ConflictException('Invalid invoice amount');
    }

    const list = await this.stripeService.listPaidInvoicePayments(invoice.stripeInvoiceId)
      .catch(() => { throw new ServiceUnavailableException('Stripe payments are temporarily unavailable'); });

    // Reject oversized or incomplete lists rather than persisting a partial reconciliation.
    if (list.has_more || list.data.length === 0 || list.data.length > 100) {
      throw new ConflictException('Incomplete Stripe payment reconciliation');
    }

    const ids = new Set<string>();
    const payments: VerifiedPayment[] = [];
    let total = 0;
    for (const payment of list.data) {
      const stripeInvoiceId = typeof payment.invoice === 'string' ? payment.invoice : payment.invoice.id;
      const cents = payment.amount_paid;
      const timestamp = payment.status_transitions.paid_at;
      if (payment.livemode !== false || payment.status !== 'paid' ||
          stripeInvoiceId !== invoice.stripeInvoiceId || payment.currency !== 'usd' ||
          !payment.id.startsWith('inpay_') || ids.has(payment.id) ||
          cents === null || !Number.isSafeInteger(cents) || cents <= 0 || cents > expectedCents ||
          timestamp === null || !Number.isSafeInteger(timestamp) || timestamp <= 0) {
        throw new ConflictException('Invalid Stripe invoice payment');
      }
      const paidAt = new Date(timestamp * 1000);
      if (!Number.isFinite(paidAt.getTime())) throw new ConflictException('Invalid Stripe payment date');
      ids.add(payment.id);
      total += cents;
      // USD uses two decimal places. Store exact decimal strings, not floating-point amounts.
      const amount = `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
      payments.push({ providerPaymentId: payment.id, amount, currency: 'USD', status: 'paid', paidAt });
    }
    if (total !== expectedCents) throw new ConflictException('Stripe payments do not match invoice amount');

    const rows = await this.repository.saveVerifiedPayments(workspaceId, userId, invoice, payments);
    if (!rows) throw new NotFoundException('Invoice not found');
    return this.response(rows);
  }
}
