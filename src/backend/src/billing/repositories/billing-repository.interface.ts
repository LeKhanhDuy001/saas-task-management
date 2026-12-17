export interface BillingPlanRecord {
  id: string;
  name: string;
  price: string;
  billingCycle: string;
  stripePriceId: string | null;
  isActive: boolean;
}

export interface BillingWorkspaceRecord {
  id: string;
  ownerId: string;
  stripeCustomerId: string | null;
}

export interface BillingSubscriptionRecord {
  id: string;
  planId: string;
  status: string;
  stripeSubscriptionId: string | null;

  plan: {
    name: string;
  };
}

export interface IBillingRepository {
  findWorkspace(
    workspaceId: string,
  ): Promise<BillingWorkspaceRecord | null>;

  findPlan(
    planId: string,
  ): Promise<BillingPlanRecord | null>;

  findActiveSubscriptions(
    workspaceId: string,
  ): Promise<BillingSubscriptionRecord[]>;

  hasBlockingStripeSubscription(
    workspaceId: string,
  ): Promise<boolean>;
}