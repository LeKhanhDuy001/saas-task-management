import { useState } from 'react'
import { BillingDashboard } from './BillingDashboard'
import { PricingPlans } from './PricingPlans'
import { InvoiceHistory } from './InvoiceHistory'

import {
  CheckoutReturnNotice,
  type CheckoutResult,
} from '../components/CheckoutReturnNotice'

import type {
  Workspace,
} from '../../workspaces/api/workspaces.api'

import { isMockMode } from '../../../lib/api-client'

import '../billing.css'

type Props = {
  workspace: Workspace
  checkoutResult: CheckoutResult | null
  onDismissCheckoutResult: () => void
}

type BillingTab = 'overview' | 'plans' | 'invoices'

export function BillingPage({
  workspace,
  checkoutResult,
  onDismissCheckoutResult,
}: Props) {
  const isOwner = workspace.role === 'OWNER'

  const [tab, setTab] = useState<BillingTab>(
    isOwner && !isMockMode ? 'overview' : 'plans',
  )

  if (!isOwner || isMockMode) {
    return <PricingPlans workspace={workspace} />
  }

  return (
    <section className="main-content billing-shell">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            WORKSPACE / BILLING
          </div>

          <h1>Billing &amp; Subscription</h1>

          <p>
            Manage plans, usage and billing history.
          </p>
        </div>
      </div>

      {checkoutResult && (
        <CheckoutReturnNotice
          result={checkoutResult}
          onDismiss={onDismissCheckoutResult}
        />
      )}

      <nav
        className="billing-tabs"
        aria-label="Billing navigation"
      >
        <button
          className={tab === 'overview' ? 'active' : ''}
          aria-pressed={tab === 'overview'}
          onClick={() => setTab('overview')}
        >
          Overview
        </button>

        <button
          className={tab === 'plans' ? 'active' : ''}
          aria-pressed={tab === 'plans'}
          onClick={() => setTab('plans')}
        >
          Plans &amp; Pricing
        </button>
        <button
          className={tab === 'invoices' ? 'active' : ''}
          aria-pressed={tab === 'invoices'}
          onClick={() => setTab('invoices')}
        >
          Invoices
        </button>
      </nav>

      {tab === 'overview' ? (
        <BillingDashboard
          key={workspace.id}
          workspaceId={workspace.id}
          onViewPlans={() => setTab('plans')}
          onViewInvoices={() => setTab('invoices')}
        />
      ) : tab === 'invoices' ? (
        <InvoiceHistory
          key={workspace.id}
          workspaceId={workspace.id}
        />
      ) : (
        <PricingPlans
          key={workspace.id}
          workspace={workspace}
        />
      )}
    </section>
  )
}
