import type { Invoice } from '../types/billing.types'
import { BillingStatusBadge } from './BillingStatusBadge'
import { InvoicePayments } from './InvoicePayments'
import { formatDate, formatMoney } from '../utils/billing-format'

type Props = {
  workspaceId: string
  invoice: Invoice
  onClose: () => void
}

export function InvoiceDetails({
  workspaceId,
  invoice,
  onClose,
}: Props) {
  return (
    <section
      className="billing-dashboard-panel billing-invoice-details"
      aria-label="Invoice details"
    >
      <div className="billing-overview-heading">
        <div>
          <h2>Invoice details</h2>
          <p className="billing-muted">
            {invoice.invoiceNumber ?? invoice.id}
          </p>
        </div>

        <button
          type="button"
          className="button billing-secondary-button"
          onClick={onClose}
        >
          Close
        </button>
      </div>

      <div className="billing-management-plan">
        <span className="billing-muted">
          Invoice amount
        </span>

        <h2>
          {formatMoney(
            invoice.amountDue,
            invoice.currency,
          )}
        </h2>

        <BillingStatusBadge
          status={invoice.status}
        />
      </div>

      <div className="billing-detail-grid">
        <div>
          <span>Invoice number</span>
          <strong>
            {invoice.invoiceNumber ?? '—'}
          </strong>
        </div>

        <div>
          <span>Currency</span>
          <strong>{invoice.currency}</strong>
        </div>

        <div>
          <span>Issued date</span>
          <strong>
            {formatDate(invoice.issuedAt)}
          </strong>
        </div>

        <div>
          <span>Period start</span>
          <strong>
            {formatDate(invoice.periodStart)}
          </strong>
        </div>

        <div>
          <span>Period end</span>
          <strong>
            {formatDate(invoice.periodEnd)}
          </strong>
        </div>

        <div>
          <span>Due date</span>
          <strong>
            {formatDate(invoice.dueAt)}
          </strong>
        </div>
      </div>

      <p className="billing-muted">
        Invoice information is synchronized
        from Stripe by the backend.
      </p>

      <InvoicePayments
        workspaceId={workspaceId}
        invoice={invoice}
      />
    </section>
  )
}
