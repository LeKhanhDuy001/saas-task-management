import { useEffect, useRef, useState } from 'react'
import { billingApi } from '../api/billing.api'

import type {
  Invoice,
  Payment,
} from '../types/billing.types'

interface Props {
  workspaceId: string
  invoice: Invoice
}

type Operation =
  | 'loading'
  | 'refreshing'
  | 'syncing'
  | null

function formatMoney(amount: string, currency: string) {
  const value = Number(amount)

  if (!Number.isFinite(value)) {
    return `${amount} ${currency}`
  }

  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    }).format(value)
  } catch {
    return `${amount} ${currency}`
  }
}

function formatDate(value: string | null) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Unable to retrieve payment information.'
}

export function InvoicePayments(props: Props) {
  return (
    <InvoicePaymentsPanel
      key={`${props.workspaceId}:${props.invoice.id}`}
      {...props}
    />
  )
}

function InvoicePaymentsPanel({
  workspaceId,
  invoice,
}: Props) {
  const [payments, setPayments] =
    useState<Payment[] | null>(null)

  const [operation, setOperation] =
    useState<Operation>('loading')

  const [error, setError] =
    useState('')

  const [message, setMessage] =
    useState('')

  const mounted = useRef(false)
  const actionLock = useRef(false)

  const invoiceId = invoice.id
  const busy = operation !== null

  // 1. Load payment history when opening an invoice.
  useEffect(() => {
    let ignore = false
    mounted.current = true

    async function loadPayments() {
      try {
        const result = await billingApi.getPayments(
          workspaceId,
          invoiceId,
        )

        if (!ignore) {
          setPayments(result.items)
        }
      } catch (error) {
        if (!ignore) {
          setError(getErrorMessage(error))
        }
      } finally {
        if (!ignore) {
          setOperation(null)
        }
      }
    }

    void loadPayments()

    return () => {
      ignore = true
      mounted.current = false
    }
  }, [workspaceId, invoiceId])

  // 2. Refresh or synchronize verified Stripe payments.
  async function executeAction(
    action: 'refreshing' | 'syncing',
  ) {
    if (busy || actionLock.current) return

    if (
      action === 'syncing' &&
      !invoice.stripeInvoiceId
    ) {
      return
    }

    actionLock.current = true

    setOperation(action)
    setError('')
    setMessage('')

    try {
      const result =
        action === 'syncing'
          ? await billingApi.syncPayments(
              workspaceId,
              invoiceId,
            )
          : await billingApi.getPayments(
              workspaceId,
              invoiceId,
            )

      if (!mounted.current) return

      setPayments(result.items)

      if (action === 'syncing') {
        setMessage(
          `Synchronization completed. ${
            result.items.length
          } payment record(s) available.`,
        )
      }
    } catch (error) {
      if (mounted.current) {
        setError(getErrorMessage(error))
      }
    } finally {
      actionLock.current = false

      if (mounted.current) {
        setOperation(null)
      }
    }
  }

  return (
    <section className="invoice-payments">
      <div className="invoice-payments-header">
        <div>
          <h3>Payment history</h3>

          {payments !== null && (
            <p>{payments.length} payment record(s)</p>
          )}
        </div>

        <div className="invoice-payments-actions">
          <button
            type="button"
            className="invoice-payment-button"
            disabled={busy}
            onClick={() => {
              void executeAction('refreshing')
            }}
          >
            {operation === 'refreshing'
              ? 'Refreshing...'
              : 'Refresh'}
          </button>

          <button
            type="button"
            className="invoice-payment-button primary"
            disabled={busy || !invoice.stripeInvoiceId}
            onClick={() => {
              void executeAction('syncing')
            }}
          >
            {operation === 'syncing'
              ? 'Synchronizing...'
              : 'Sync payments'}
          </button>
        </div>
      </div>

      {!invoice.stripeInvoiceId && (
        <p className="invoice-payments-notice">
          This invoice is not linked to Stripe.
        </p>
      )}

      {error && (
        <div
          className="invoice-payments-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {message && (
        <div
          className="invoice-payments-success"
          role="status"
        >
          {message}
        </div>
      )}

      {operation === 'loading' && (
        <p>Loading payments...</p>
      )}

      {payments !== null &&
        payments.length === 0 && (
          <div className="invoice-payments-empty">
            <strong>No payment records found.</strong>

            <p>
              {invoice.status === 'paid'
                ? 'This invoice is marked as paid. Synchronize with Stripe to retrieve available payment records.'
                : 'No payments are recorded for this invoice.'}
            </p>
          </div>
        )}

      {payments !== null &&
        payments.length > 0 && (
          <div className="invoice-payments-table-wrap">
            <table className="invoice-payments-table">
              <thead>
                <tr>
                  <th>Payment reference</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Paid at</th>
                </tr>
              </thead>

              <tbody>
                {payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>
                      {payment.providerPaymentId
                        ?? payment.id}
                    </td>

                    <td>
                      {formatMoney(
                        payment.amount,
                        payment.currency,
                      )}
                    </td>

                    <td>
                      <span
                        className={
                          payment.status === 'paid'
                            ? 'invoice-payment-status paid'
                            : 'invoice-payment-status'
                        }
                      >
                        {payment.status}
                      </span>
                    </td>

                    <td>
                      {formatDate(payment.paidAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      <p className="invoice-payments-notice">
        Synchronization imports verified payment records
        from Stripe. It does not charge the customer.
      </p>
    </section>
  )
}