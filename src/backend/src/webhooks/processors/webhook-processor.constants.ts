
export const WEBHOOK_PROCESSOR_REPOSITORY = Symbol(
  'WEBHOOK_PROCESSOR_REPOSITORY',
);

export const STRIPE_EVENT_TYPE = {
  CHECKOUT_COMPLETED: 'checkout.session.completed',
  CHECKOUT_EXPIRED: 'checkout.session.expired',
  INVOICE_PAID: 'invoice.paid',
  INVOICE_PAYMENT_FAILED: 'invoice.payment_failed',
  SUBSCRIPTION_CREATED: 'customer.subscription.created',
  SUBSCRIPTION_UPDATED: 'customer.subscription.updated',
  SUBSCRIPTION_DELETED: 'customer.subscription.deleted',
} as const;

// Events currently supported by business processors.
export const SUPPORTED_STRIPE_EVENT_TYPES: ReadonlySet<string> =
  new Set([
    STRIPE_EVENT_TYPE.CHECKOUT_COMPLETED,
    STRIPE_EVENT_TYPE.INVOICE_PAID,
    STRIPE_EVENT_TYPE.INVOICE_PAYMENT_FAILED,
    STRIPE_EVENT_TYPE.SUBSCRIPTION_UPDATED,
    STRIPE_EVENT_TYPE.SUBSCRIPTION_DELETED,
  ]);
