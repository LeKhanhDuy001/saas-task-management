export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');

export interface PaymentInvoice {
  id: string;
  stripeInvoiceId: string | null;
  amountDue: string;
  currency: string;
  status: string;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  providerPaymentId: string | null;
  amount: string;
  currency: string;
  status: string;
  paidAt: Date | null;
  createdAt: Date;
}

export interface VerifiedPayment {
  providerPaymentId: string;
  amount: string;
  currency: 'USD';
  status: 'paid';
  paidAt: Date;
}

export interface IPaymentRepository {
  findInvoiceForOwner(workspaceId: string, userId: string, invoiceId: string): Promise<PaymentInvoice | null>;
  listForOwner(workspaceId: string, userId: string, invoiceId: string): Promise<PaymentRecord[] | null>;
  saveVerifiedPayments(
    workspaceId: string,
    userId: string,
    invoice: PaymentInvoice,
    payments: VerifiedPayment[],
  ): Promise<PaymentRecord[] | null>;
}
