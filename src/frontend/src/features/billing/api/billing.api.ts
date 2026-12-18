import {
  ApiError,
  apiRequest,
  isMockMode,
} from '../../../lib/api-client'

import type {
  PlansResponse,
  Subscription,
  BillingDashboard,
  InvoiceListResponse,
  PaymentListResponse,
  CreateCheckoutSessionRequest,
  CheckoutSessionResponse,
  PortalSessionResponse,
} from '../types/billing.types'

// Billing requires the real backend API.
function requireRealApi() {
  if (isMockMode) {
    throw new ApiError(
      'Billing is unavailable in mock mode. Connect to the backend API.',
      503,
      'BILLING_MOCK_UNSUPPORTED',
    )
  }
}

function workspacePath(workspaceId: string) {
  return `/workspaces/${encodeURIComponent(workspaceId)}`
}

function paymentPath(
  workspaceId: string,
  invoiceId: string,
) {
  return `${workspacePath(workspaceId)}/invoices/${encodeURIComponent(invoiceId)}/payments`
}

export const billingApi = {
  // ========================================
  // 1. GET PLANS
  // ========================================

  async getPlans() {
    requireRealApi()

    return apiRequest<PlansResponse>('/plans')
  },

  // ========================================
  // 2. GET SUBSCRIPTION
  // ========================================

  async getSubscription(workspaceId: string) {
    requireRealApi()

    return apiRequest<Subscription>(
      `${workspacePath(workspaceId)}/subscription`,
    )
  },

  // ========================================
  // 3. GET BILLING DASHBOARD
  // ========================================

  async getDashboard(workspaceId: string) {
    requireRealApi()

    return apiRequest<BillingDashboard>(
      `${workspacePath(workspaceId)}/billing/dashboard`,
    )
  },

  // ========================================
  // 4. CREATE CHECKOUT SESSION
  // ========================================

  async createCheckoutSession(
    workspaceId: string,
    input: CreateCheckoutSessionRequest,
  ) {
    requireRealApi()

    return apiRequest<CheckoutSessionResponse>(
      `${workspacePath(workspaceId)}/billing/checkout-session`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    )
  },

  // ========================================
  // 5. CREATE CUSTOMER PORTAL SESSION
  // ========================================

  async createPortalSession(workspaceId: string) {
    requireRealApi()

    return apiRequest<PortalSessionResponse>(
      `${workspacePath(workspaceId)}/billing/portal-session`,
      {
        method: 'POST',
      },
    )
  },

  // ========================================
  // 6. GET INVOICES
  // ========================================

  async getInvoices(
    workspaceId: string,
    page = 1,
    limit = 20,
  ) {
    requireRealApi()

    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    })

    return apiRequest<InvoiceListResponse>(
      `${workspacePath(workspaceId)}/invoices?${query}`,
    )
  },

  // ========================================
  // 7. GET PAYMENTS
  // ========================================

  async getPayments(
    workspaceId: string,
    invoiceId: string,
  ) {
    requireRealApi()

    return apiRequest<PaymentListResponse>(
      paymentPath(workspaceId, invoiceId),
    )
  },

  // ========================================
  // 8. SYNCHRONIZE PAYMENTS
  // ========================================

  async syncPayments(
    workspaceId: string,
    invoiceId: string,
  ) {
    requireRealApi()

    return apiRequest<PaymentListResponse>(
      `${paymentPath(workspaceId, invoiceId)}/sync`,
      {
        method: 'POST',
      },
    )
  },
}
