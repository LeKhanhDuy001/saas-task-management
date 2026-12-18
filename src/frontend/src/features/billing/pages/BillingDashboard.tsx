import { useBillingDashboard } from '../hooks/useBillingDashboard'
import { UsageCard } from '../components/UsageCard'
import { SubscriptionManagement } from '../components/SubscriptionManagement'
import { BillingStatusBadge } from '../components/BillingStatusBadge'
import { formatMoney, formatDate } from '../utils/billing-format'

type Props = {
  workspaceId: string
  onViewPlans: () => void
  onViewInvoices: () => void
}

export function BillingDashboard({
  workspaceId,
  onViewPlans,
  onViewInvoices,
}: Props) {
  const { state, refresh } =
    useBillingDashboard(workspaceId)

  if (state.status === 'loading') {
    return (
      <div className="billing-notice" role="status">
        Loading billing dashboard…
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="billing-notice billing-error" role="alert">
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

  const dashboard = state.data
  const plan = dashboard.effectivePlan
  const subscription = dashboard.subscription
  const usage = dashboard.usage

  return (
    <div className="billing-overview">
      <div className="billing-overview-heading">
        <div>
          <h2>Billing overview</h2>
          <p className="billing-muted">
            {dashboard.workspaceName}
          </p>
        </div>

        <button
          className="button billing-secondary-button"
          onClick={refresh}
        >
          Refresh
        </button>
      </div>

      <section className="billing-effective-plan">
        <div>
          <span className="billing-muted">
            Effective plan
          </span>

          <h2>{plan.name} Plan</h2>

          <div className="billing-dashboard-price">
            {formatMoney(plan.price, plan.currency)}
            <span> / {plan.billingCycle}</span>
          </div>

          <p className="billing-muted">
            {plan.advancedDashboard
              ? 'Advanced dashboard included'
              : 'Standard workspace features'}
          </p>
        </div>

        <button
          className="button button-primary"
          onClick={onViewPlans}
        >
          View plans
        </button>
      </section>

      <section>
        <h2 className="billing-section-title">
          Resource usage
        </h2>

        <div className="billing-usage-grid">
          <UsageCard
            title="Team members"
            used={usage.members}
            limit={plan.maxMembers}
          />

          <UsageCard
            title="Boards"
            used={usage.boards}
            limit={plan.maxBoards}
          />

          <UsageCard
            title="Storage"
            used={usage.storageUsedMb}
            limit={plan.maxStorageMb}
            unit=" MB"
          />
        </div>
      </section>

      <section className="billing-dashboard-panel">
        <h2 className="billing-section-title">
          Latest subscription
        </h2>

        {subscription ? (
          <>
            <div className="billing-detail-grid">
              <div>
                <span>Subscription plan</span>
                <strong>{subscription.planName}</strong>
              </div>

              <div>
                <span>Status</span>
                <BillingStatusBadge
                  status={subscription.status}
                />
              </div>

              <div>
                <span>Period start</span>
                <strong>
                  {formatDate(subscription.currentPeriodStart)}
                </strong>
              </div>

              <div>
                <span>Period end</span>
                <strong>
                  {formatDate(subscription.currentPeriodEnd)}
                </strong>
              </div>

              <div>
                <span>Scheduled cancellation</span>
                <strong>
                  {subscription.cancelAtPeriodEnd
                    ? 'Yes'
                    : 'No'}
                </strong>
              </div>

              <div>
                <span>Stripe customer</span>
                <strong>
                  {dashboard.hasStripeCustomer
                    ? 'Connected'
                    : 'Not connected'}
                </strong>
              </div>
            </div>

            {subscription.cancelAtPeriodEnd && (
              <div className="billing-cancel-notice">
                This subscription is scheduled to end on{' '}
                {formatDate(subscription.currentPeriodEnd)}.
              </div>
            )}
          </>
        ) : (
          <p className="billing-muted">
            No subscription information available.
          </p>
        )}
      </section>

      <SubscriptionManagement
        dashboard={dashboard}
      />

      <section className="billing-dashboard-panel">
        <div className="billing-overview-heading">
          <h2 className="billing-section-title">
            Recent invoices
          </h2>

          <button
            className="button billing-secondary-button"
            onClick={onViewInvoices}
          >
            View all ({dashboard.invoiceCount})
          </button>
        </div>

        {dashboard.recentInvoices.length === 0 ? (
          <p className="billing-muted">
            No invoices have been issued.
          </p>
        ) : (
          <div className="billing-table-scroll">
            <table className="billing-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Issued date</th>
                  <th>Amount due</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {dashboard.recentInvoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      {invoice.invoiceNumber ?? invoice.id}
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="billing-footer">
        Snapshot as of{' '}
        {new Date(dashboard.asOf).toLocaleString()}
      </p>
    </div>
  )
}
