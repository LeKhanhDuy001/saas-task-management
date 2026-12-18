// ==========================================
// PLANS
// ==========================================

export interface Plan {
  id: string
  name: string
  price: number
  currency: string
  maxMembers: number
  maxBoards: number
}

export interface PlansResponse {
  items: Plan[]
}

// ==========================================
// SUBSCRIPTION
// ==========================================

export interface Subscription {
  workspaceId: string
  planId: string
  status: string
}

// ==========================================
// INVOICE
// ==========================================

export interface Invoice {
  id: string
  subscriptionId: string
  stripeInvoiceId: string | null
  invoiceNumber: string | null
  amountDue: string
  currency: string
  status: string
  periodStart: string | null
  periodEnd: string | null
  issuedAt: string
  dueAt: string | null
  createdAt: string
}

export interface InvoiceListResponse {
  items: Invoice[]
  page: number
  limit: number
  total: number
  totalPages: number
}

// ==========================================
// PAYMENT
// ==========================================

export interface Payment {
  id: string
  invoiceId: string
  providerPaymentId: string | null
  amount: string
  currency: string
  status: string
  paidAt: string | null
  createdAt: string
}

export interface PaymentListResponse {
  items: Payment[]
}

// ==========================================
// BILLING DASHBOARD
// ==========================================

export interface DashboardPlan {
  id: string
  name: string
  price: string
  currency: string
  billingCycle: string
  maxMembers: number
  maxBoards: number
  maxStorageMb: number
  advancedDashboard: boolean
}

export interface DashboardSubscription {
  id: string
  planId: string
  planName: string
  status: string
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
}

export interface DashboardUsage {
  members: number
  boards: number
  storageUsedMb: number | null
}

export interface BillingDashboard {
  workspaceId: string
  workspaceName: string
  effectivePlan: DashboardPlan
  subscription: DashboardSubscription | null
  usage: DashboardUsage
  hasStripeCustomer: boolean
  invoiceCount: number
  recentInvoices: Invoice[]
  asOf: string
}

// ==========================================
// STRIPE SESSIONS
// ==========================================

export interface CreateCheckoutSessionRequest {
  planId: string
}

export interface CheckoutSessionResponse {
  checkoutUrl: string
}

export interface PortalSessionResponse {
  portalUrl: string
}
