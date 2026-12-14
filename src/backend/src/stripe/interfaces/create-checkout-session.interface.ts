export interface CreateCheckoutSessionInput {
  workspaceId: string;
  planId: string;
  stripePriceId: string;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey: string;
  customerId?: string;
}