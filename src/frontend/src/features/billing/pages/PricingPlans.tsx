import { useEffect, useRef, useState } from 'react'

import { billingApi } from '../api/billing.api'

import type {
  Plan,
  Subscription,
} from '../types/billing.types'

import type {
  Workspace,
} from '../../workspaces/api/workspaces.api'

import { isMockMode } from '../../../lib/api-client'

import '../billing.css'

type Props = {
  workspace: Workspace
}

type PricingData = {
  plans: Plan[]
  subscription: Subscription
}

function formatPrice(plan: Plan) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: plan.currency,
  }).format(plan.price)
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Unable to load billing information.'
}

export function PricingPlans({ workspace }: Props) {
  const [data, setData] = useState<PricingData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)

  const mounted = useRef(false)
  const checkoutPending = useRef(false)

  const isOwner = workspace.role === 'OWNER'

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (isMockMode) return

    let active = true

    async function loadPricing() {
      setLoading(true)
      setError(null)
      setData(null)

      try {
        const plans = await billingApi.getPlans()

        if (!active) return

        const subscription = await billingApi.getSubscription(
          workspace.id,
        )

        if (!active) return

        setData({
          plans: plans.items,
          subscription,
        })
      } catch (error) {
        if (active) setError(errorMessage(error))
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadPricing()

    return () => {
      active = false
    }
  }, [workspace.id, reload])

  const currentPlan = data?.plans.find(
    (plan) => plan.id === data.subscription.planId,
  )

  const canUpgrade =
    isOwner &&
    !loading &&
    currentPlan?.name === 'Free' &&
    data !== null &&
    ['active', 'trialing'].includes(data.subscription.status)

  async function handleUpgrade(plan: Plan) {
    if (
      !canUpgrade ||
      plan.name !== 'Pro' ||
      plan.price <= 0 ||
      checkoutPending.current
    ) {
      return
    }

    checkoutPending.current = true
    setBusy(true)
    setCheckoutError(null)

    try {
      const result = await billingApi.createCheckoutSession(
        workspace.id,
        { planId: plan.id },
      )

      if (!mounted.current) return

      const url = new URL(result.checkoutUrl)

      if (
        url.protocol !== 'https:' ||
        url.hostname !== 'checkout.stripe.com'
      ) {
        throw new Error('Invalid Stripe checkout URL.')
      }

      window.location.assign(url.href)
    } catch (error) {
      if (mounted.current) {
        setCheckoutError(errorMessage(error))
      }
    } finally {
      checkoutPending.current = false

      if (mounted.current) setBusy(false)
    }
  }

  return (
    <section className="main-content billing-pricing">
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE / BILLING</div>
          <h1>Plans &amp; Pricing</h1>
          <p>
            Manage the subscription for {workspace.name}.
          </p>
        </div>
      </div>

      {isMockMode ? (
        <div className="billing-notice">
          Billing requires the real Backend API.
          Payments are unavailable in demo mode.
        </div>
      ) : loading ? (
        <div className="billing-notice" role="status">
          Loading billing information…
        </div>
      ) : error ? (
        <div className="billing-notice billing-error" role="alert">
          <p>{error}</p>
          <button
            className="button button-primary"
            onClick={() => setReload((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      ) : data ? (
        <>
          <div className="billing-current">
            <div>
              <span>Latest subscription</span>
              <h2>
                {currentPlan?.name ?? 'Unavailable'} Plan
              </h2>
            </div>

            <span className="billing-status">
              {data.subscription.status}
            </span>
          </div>

          {!isOwner && (
            <div className="billing-notice">
              Only the Workspace Owner can change the plan.
            </div>
          )}

          {checkoutError && (
            <div
              className="billing-notice billing-error"
              role="alert"
            >
              {checkoutError}
            </div>
          )}

          <div className="billing-plan-grid">
            {data.plans.map((plan) => {
              const isCurrent =
                plan.id === data.subscription.planId

              const isPro = plan.name === 'Pro'

              const eligible =
                canUpgrade && isPro && plan.price > 0

              return (
                <article
                  className={`billing-plan ${
                    isPro ? 'billing-plan-pro' : ''
                  }`}
                  key={plan.id}
                >
                  <div className="billing-plan-heading">
                    <h2>{plan.name}</h2>
                    {isCurrent && (
                      <span className="billing-current-label">
                        Subscribed
                      </span>
                    )}
                  </div>

                  <div className="billing-price">
                    {formatPrice(plan)}
                  </div>

                  <p className="billing-description">
                    {isPro
                      ? 'For growing teams'
                      : 'For small teams'}
                  </p>

                  <hr />

                  <ul className="billing-features">
                    <li>{plan.maxMembers} team members</li>
                    <li>{plan.maxBoards} boards</li>
                    <li>Workspace collaboration</li>
                  </ul>

                  <button
                    type="button"
                    className={
                      eligible
                        ? 'button button-primary'
                        : 'button billing-disabled-button'
                    }
                    disabled={!eligible || busy}
                    onClick={() => void handleUpgrade(plan)}
                  >
                    {isCurrent
                      ? 'Subscribed plan'
                      : eligible
                        ? busy
                          ? 'Opening checkout…'
                          : 'Upgrade to Pro'
                        : 'Unavailable'}
                  </button>
                </article>
              )
            })}
          </div>

          {data.plans.length === 0 && (
            <div className="billing-notice">
              No active plans are available.
            </div>
          )}

          <p className="billing-footer">
            Secure payment with Stripe.
            Your plan is updated after verified payment.
          </p>
        </>
      ) : null}
    </section>
  )
}
