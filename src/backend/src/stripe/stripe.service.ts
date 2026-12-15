import { Inject, Injectable, } from '@nestjs/common';
import type Stripe from 'stripe';
import { STRIPE_CLIENT } from './stripe.constants.js';
import type { CreateCheckoutSessionInput, } from './interfaces/create-checkout-session.interface.js';

@Injectable()
export class StripeService {
  constructor(
    @Inject(STRIPE_CLIENT)
    private readonly stripe: Stripe,
  ) { }

  async retrievePrice(
    priceId: string,
  ): Promise<Stripe.Price> {
    return this.stripe.prices.retrieve(priceId);
  }

  async createCheckoutSession(
    input: CreateCheckoutSessionInput,
  ): Promise<Stripe.Checkout.Session> {
    const metadata = {
      workspaceId: input.workspaceId,
      planId: input.planId,
    };

    return this.stripe.checkout.sessions.create(
      {
        mode: 'subscription',
        line_items: [
          {
            price: input.stripePriceId,
            quantity: 1,
          },
        ],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        client_reference_id: input.workspaceId,
        metadata,
        subscription_data: {
          metadata,
        },
        ...(input.customerId
          ? { customer: input.customerId }
          : {}),
      },
      {
        idempotencyKey: input.idempotencyKey,
      },
    );
  }

  async retrieveCheckoutSession(
    sessionId: string,
  ): Promise<Stripe.Checkout.Session> {
    return this.stripe.checkout.sessions.retrieve(
      sessionId,
    );
  }

  constructWebhookEvent(
    rawBody: Buffer,
    signature: string,
    signingSecret: string,
  ): Stripe.Event {
    return this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      signingSecret,
    );
  }

  async retrieveInvoice(
    invoiceId: string,
  ): Promise<Stripe.Invoice> {
    return this.stripe.invoices.retrieve(
      invoiceId,
    );
  }

  async retrieveSubscription(
    subscriptionId: string,
  ): Promise<Stripe.Subscription> {
    return this.stripe.subscriptions.retrieve(
      subscriptionId,
    );
  }

  listPaidInvoicePayments(invoiceId: string) {
    return this.stripe.invoicePayments.list({
      invoice: invoiceId,
      status: 'paid',
      limit: 100,
    });
  }

  retrievePortalConfiguration(configurationId: string) {
    return this.stripe.billingPortal.configurations.retrieve(
      configurationId,
    );
  }

  createPortalSession(
    customerId: string,
    configurationId: string,
    returnUrl: string,
  ) {
    return this.stripe.billingPortal.sessions.create({
      customer: customerId,
      configuration: configurationId,
      return_url: returnUrl,
    });
  }
}