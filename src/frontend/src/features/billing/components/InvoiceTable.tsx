import type { Invoice } from '../types/billing.types'
import { BillingStatusBadge } from './BillingStatusBadge'
import { formatDate, formatMoney } from '../utils/billing-format'

type Props = {
  invoices: Invoice[]
  onSelect: (invoice: Invoice) => void
}

export function InvoiceTable({
  invoices,
  onSelect,
}: Props) {
  if (invoices.length === 0) {
    return (
      <div className="billing-notice">
        No invoices found.
      </div>
    )
  }

  return (
    <div className="billing-table-scroll">
      <table className="billing-table">
        <thead>
          <tr>
            <th>Invoice number</th>
            <th>Issued date</th>
            <th>Amount due</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {invoices.map((invoice) => (
            <tr key={invoice.id}>
              <td>
                <strong>
                  {invoice.invoiceNumber ?? invoice.id}
                </strong>
              </td>

              <td>
                {formatDate(invoice.issuedAt)}
              </td>

              <td>
                {formatMoney(
                  invoice.amountDue,
                  invoice.currency,
                )}
              </td>

              <td>
                <BillingStatusBadge
                  status={invoice.status}
                />
              </td>

              <td>
                <button
                  type="button"
                  className="billing-text-button"
                  onClick={() => onSelect(invoice)}
                >
                  Details
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
