import { useEffect, useRef, useState } from 'react'

import { billingApi } from '../api/billing.api'
import { BillingStatusBadge } from './BillingStatusBadge'
import { formatDate, formatMoney } from '../utils/billing-format'

import type { BillingDashboard } from '../types/billing.types'

type Props = {
  dashboard: BillingDashboard
}

export function SubscriptionManagement({
  dashboard,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const mounted = useRef(false)
  const pending = useRef(false)

  const plan = dashboard.effectivePlan
  const subscription = dashboard.subscription

  const isCurrentPro =
    plan.name === 'Pro' &&
    subscription?.planId === plan.id &&
    subscription.status === 'active'

  const isScheduledToCancel =
    subscription?.cancelAtPeriodEnd === true

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  async function handleManageSubscription() {
    if (
      pending.current ||
      !dashboard.hasStripeCustomer
    ) {
      return
    }

    pending.current = true
    setBusy(true)
    setError(null)

    try {
      const result = await billingApi.createPortalSession(
        dashboard.workspaceId,
      )

      if (!mounted.current) return

      const url = new URL(result.portalUrl)

      const trusted =
        url.origin === 'https://billing.stripe.com' &&
        !url.username &&
        !url.password &&
        (
          url.pathname === '/p/session' ||
          url.pathname.startsWith('/p/session/')
        )

      if (!trusted) {
        throw new Error('Invalid Stripe portal URL.')
      }

      window.location.assign(url.href)
    } catch (error) {
      if (mounted.current) {
        setError(
          error instanceof Error
            ? error.message
            : 'Unable to open Stripe Customer Portal.',
        )
      }
    } finally {
      pending.current = false

      if (mounted.current) {
        setBusy(false)
      }
    }
  }

  return (
    <section className="billing-dashboard-panel billing-management">
      <div className="billing-overview-heading">
        <div>
          <h2>Subscription management</h2>
          <p className="billing-muted">
            Manage your billing and subscription renewal.
          </p>
        </div>

        {subscription && (
          <BillingStatusBadge
            status={subscription.status}
          />
        )}
      </div>

      <div className="billing-management-plan">
        <span className="billing-muted">
          Effective plan
        </span>

        <h2>{plan.name} Plan</h2>

        <strong>
          {formatMoney(plan.price, plan.currency)}
          <small> / {plan.billingCycle}</small>
        </strong>
      </div>

      <div className="billing-detail-grid">
        <div>
          <span>Current period start</span>
          <strong>
            {formatDate(
              subscription?.currentPeriodStart ?? null,
            )}
          </strong>
        </div>

        <div>
          <span>Current period end</span>
          <strong>
            {formatDate(
              subscription?.currentPeriodEnd ?? null,
            )}
          </strong>
        </div>

        <div>
          <span>Renewal status</span>
          <strong>
            {isScheduledToCancel
              ? 'Cancellation scheduled'
              : isCurrentPro
                ? 'Not scheduled to cancel'
                : 'Not applicable / check subscription'}
          </strong>
        </div>

        <div>
          <span>Payment provider</span>
          <strong>Stripe</strong>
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

      {isScheduledToCancel && (
        <div className="billing-cancel-notice">
          Cancellation is scheduled for the end of
          the subscription period on{' '}
          {formatDate(
            subscription?.currentPeriodEnd ?? null,
          )}.

          Check the billing overview for your
          current effective plan.
        </div>
      )}

      {error && (
        <div
          className="billing-notice billing-error"
          role="alert"
        >
          {error}
        </div>
      )}

      <div className="billing-management-actions">
        <button
          type="button"
          className="button button-primary"
          disabled={
            busy || !dashboard.hasStripeCustomer
          }
          onClick={() =>
            void handleManageSubscription()
          }
        >
          {busy
            ? 'Opening Stripe portal…'
            : 'Manage subscription'}
        </button>

        <p className="billing-muted">
          {dashboard.hasStripeCustomer
            ? 'Manage payment methods, invoices and renewal securely with Stripe.'
            : 'Stripe billing becomes available after a customer is linked to this workspace.'}
        </p>
      </div>
    </section>
  )
}
