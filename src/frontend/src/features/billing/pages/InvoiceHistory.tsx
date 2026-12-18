import { useState } from 'react'
import { useInvoices } from '../hooks/useInvoices'
import { InvoiceTable } from '../components/InvoiceTable'
import { InvoiceDetails } from '../components/InvoiceDetails'
import { formatMoney } from '../utils/billing-format'

type Props = {
  workspaceId: string
}

export function InvoiceHistory({
  workspaceId,
}: Props) {
  const {
    state,
    page,
    limit,
    changePage,
    changeLimit,
    refresh,
  } = useInvoices(workspaceId)

  const [statusFilter, setStatusFilter] =
    useState('all')

  const [selectedId, setSelectedId] =
    useState<string | null>(null)

  if (state.status === 'loading') {
    return (
      <div className="billing-notice" role="status">
        Loading invoices…
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div
        className="billing-notice billing-error"
        role="alert"
      >
        <p>{state.message}</p>

        <button
          className="button button-primary"
          onClick={refresh}
        >
          Try again
        </button>
      </div>
    )
  }

  const data = state.data

  const paidInvoices = data.items.filter(
    (invoice) => invoice.status === 'paid',
  )

  const openCount = data.items.filter(
    (invoice) => invoice.status === 'open',
  ).length

  const totalsByCurrency = new Map<string, number>()

  for (const invoice of paidInvoices) {
    const amount = Number(invoice.amountDue)

    if (!Number.isFinite(amount)) continue

    totalsByCurrency.set(
      invoice.currency,
      (totalsByCurrency.get(invoice.currency) ?? 0)
        + amount,
    )
  }

  const paidSummary =
    totalsByCurrency.size > 0
      ? Array.from(totalsByCurrency)
          .map(([currency, total]) =>
            formatMoney(total, currency),
          )
          .join(' + ')
      : '—'

  const filteredInvoices = data.items.filter(
    (invoice) =>
      statusFilter === 'all' ||
      invoice.status === statusFilter,
  )

  const selectedInvoice = filteredInvoices.find(
    (invoice) => invoice.id === selectedId,
  )

  const statusOptions = Array.from(
    new Set([
      'paid',
      'open',
      'draft',
      'void',
      'uncollectible',
      ...data.items.map((invoice) => invoice.status),
    ]),
  )

  const first =
    data.items.length > 0
      ? (page - 1) * limit + 1
      : 0

  const last =
    data.items.length > 0
      ? first + data.items.length - 1
      : 0

  return (
    <div className="billing-overview">
      <div className="billing-overview-heading">
        <div>
          <h2>Invoice history</h2>
          <p className="billing-muted">
            View invoices across all subscriptions.
          </p>
        </div>

        <button
          className="button billing-secondary-button"
          onClick={refresh}
        >
          Refresh
        </button>
      </div>

      <div className="billing-usage-grid">
        <article className="billing-usage-card">
          <span className="billing-muted">
            Total invoices
          </span>
          <h2>{data.total}</h2>
        </article>

        <article className="billing-usage-card">
          <span className="billing-muted">
            Paid invoice value on this page
          </span>
          <h2>{paidSummary}</h2>
        </article>

        <article className="billing-usage-card">
          <span className="billing-muted">
            Open invoices on this page
          </span>
          <h2>{openCount}</h2>
        </article>
      </div>

      <section className="billing-dashboard-panel">
        <div className="billing-overview-heading">
          <h2>Invoices</h2>

          <div className="billing-invoice-filters">
            <label>
              Status (this page)

              <select
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value)
                  setSelectedId(null)
                }}
              >
                <option value="all">
                  All statuses
                </option>

                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {status.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Rows per page

              <select
                value={limit}
                onChange={(event) => {
                  setSelectedId(null)
                  changeLimit(Number(event.target.value))
                }}
              >
                {[1, 5, 10, 20, 50].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <InvoiceTable
          invoices={filteredInvoices}
          onSelect={(invoice) =>
            setSelectedId(invoice.id)
          }
        />

        <div className="billing-pagination">
          <span className="billing-muted">
            Showing {first}–{last} of {data.total}.
            {' '}
            {filteredInvoices.length} match the filter.
          </span>

          <div className="billing-pagination-buttons">
            <button
              className="button billing-secondary-button"
              disabled={page <= 1}
              onClick={() => {
                setSelectedId(null)
                changePage(page - 1)
              }}
            >
              Previous
            </button>

            <span>
              {page} / {Math.max(1, data.totalPages)}
            </span>

            <button
              className="button billing-secondary-button"
              disabled={page >= data.totalPages}
              onClick={() => {
                setSelectedId(null)
                changePage(page + 1)
              }}
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {selectedInvoice && (
        <InvoiceDetails
          workspaceId={workspaceId}
          invoice={selectedInvoice}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  )
}
