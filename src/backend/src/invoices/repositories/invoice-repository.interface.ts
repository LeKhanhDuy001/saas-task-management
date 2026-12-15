export const INVOICE_REPOSITORY = Symbol('INVOICE_REPOSITORY');

export interface InvoiceRecord {
  id: string;
  subscriptionId: string;
  stripeInvoiceId: string | null;
  invoiceNumber: string | null;
  amountDue: string;
  currency: string;
  status: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  issuedAt: Date;
  dueAt: Date | null;
  createdAt: Date;
}

export interface InvoicePage {
  items: InvoiceRecord[];
  total: number;
}

export interface IInvoiceRepository {
  findPageForOwner(
    workspaceId: string,
    userId: string,
    page: number,
    limit: number,
  ): Promise<InvoicePage | null>;
}
