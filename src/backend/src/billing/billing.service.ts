import {
  Inject,
  Injectable,
  BadRequestException,
  BadGatewayException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BILLING_REPOSITORY } from './billing.constants.js';
import type { IBillingRepository } from './repositories/billing-repository.interface.js';
import { StripeService } from '../stripe/stripe.service.js';
import type { CheckoutSessionResponseDto } from './dto/checkout-session-response.dto.js';

@Injectable()
export class BillingService {
  constructor(
    @Inject(BILLING_REPOSITORY)
    private readonly billingRepository:
      IBillingRepository,

    private readonly stripeService:
      StripeService,
  ) {}

  async createCheckoutSession(
    workspaceId: string,
    planId: string,
    userId: string,
  ): Promise<CheckoutSessionResponseDto> {

    // Kiểm tra Workspace
    const workspace =
      await this.billingRepository.findWorkspace(
        workspaceId,
      );

    if (!workspace) {
      throw new NotFoundException(
        'Workspace not found',
      );
    }

    // Kiểm tra chủ sở hữu
    if (workspace.ownerId !== userId) {
      throw new ForbiddenException(
        'Only workspace owner can upgrade plan',
      );
    }

    // Kiểm tra Plan
    const plan =
      await this.billingRepository.findPlan(
        planId,
      );

    if (!plan || !plan.isActive) {
      throw new NotFoundException(
        'Active plan not found',
      );
    }

    // Chỉ cho phép nâng cấp lên Pro monthly
    if (
      plan.name !== 'Pro' ||
      plan.billingCycle !== 'monthly' ||
      Number(plan.price) <= 0
    ) {
      throw new BadRequestException(
        'Only Pro monthly upgrade is supported',
      );
    }

    if (!plan.stripePriceId) {
      throw new BadRequestException(
        'Plan has no Stripe Price ID',
      );
    }

    // Kiểm tra Subscription hiện tại
    const subscriptions =
      await this.billingRepository
        .findActiveSubscriptions(workspaceId);

    if (subscriptions.length !== 1) {
      throw new ConflictException(
        'Workspace must have exactly one active plan',
      );
    }

    const currentSubscription =
      subscriptions[0];

    if (
      !currentSubscription ||
      currentSubscription.plan.name !== 'Free'
    ) {
      throw new ConflictException(
        'Workspace is not eligible for Free to Pro upgrade',
      );
    }

    // Không tạo đăng ký Stripe trùng
    const hasStripeSubscription =
      await this.billingRepository
        .hasBlockingStripeSubscription(
          workspaceId,
        );

    if (hasStripeSubscription) {
      throw new ConflictException(
        'Workspace already has an existing Stripe subscription',
      );
    }

    // Kiểm tra URL Frontend
    const appWebUrl = process.env.APP_WEB_URL;

    if (!appWebUrl) {
      throw new ServiceUnavailableException(
        'Billing URL is not configured',
      );
    }

    let frontendUrl: URL;

    try {
      frontendUrl = new URL(appWebUrl);

      if (
        !['http:', 'https:'].includes(
          frontendUrl.protocol,
        )
      ) {
        throw new Error('Invalid protocol');
      }

    } catch {
      throw new ServiceUnavailableException(
        'Invalid billing URL configuration',
      );
    }

    const successUrl = new URL('/', frontendUrl);

    successUrl.searchParams.set(
      'billing',
      'success',
    );

    successUrl.searchParams.set(
      'workspaceId',
      workspaceId,
    );

    const cancelUrl = new URL('/', frontendUrl);

    cancelUrl.searchParams.set(
      'billing',
      'cancel',
    );

    cancelUrl.searchParams.set(
      'workspaceId',
      workspaceId,
    );

    // Kiểm tra giá thực tế trên Stripe
    const stripePrice = await this.stripeService
      .retrievePrice(plan.stripePriceId)
      .catch(() => {
        throw new BadGatewayException(
          'Unable to verify Stripe price',
        );
      });

    if (
      !stripePrice.active ||
      stripePrice.livemode ||
      stripePrice.currency !== 'usd' ||
      stripePrice.unit_amount !==
        Math.round(Number(plan.price) * 100) ||
      stripePrice.recurring?.interval !== 'month' ||
      stripePrice.recurring?.interval_count !== 1
    ) {
      throw new ConflictException(
        'Stripe price configuration mismatch',
      );
    }

    // Idempotency Key cho lần nâng cấp
    const idempotencyKey =
      `upgrade:${workspaceId}:` +
      `${currentSubscription.id}:${plan.id}`;

    // Tạo Checkout Session
    const session = await this.stripeService
      .createCheckoutSession({
        workspaceId,

        planId: plan.id,

        stripePriceId: plan.stripePriceId,

        successUrl: successUrl.toString(),

        cancelUrl: cancelUrl.toString(),

        idempotencyKey,

        customerId:
          workspace.stripeCustomerId ?? undefined,
      })
      .catch(() => {
        throw new BadGatewayException(
          'Unable to create Stripe checkout session',
        );
      });

    // Kiểm tra trạng thái Checkout hiện tại
    const currentSession = await this.stripeService
      .retrieveCheckoutSession(session.id)
      .catch(() => {
        throw new BadGatewayException(
          'Unable to verify checkout session',
        );
      });

    if (
      currentSession.status !== 'open' ||
      !currentSession.url ||
      currentSession.livemode ||
      currentSession.expires_at <=
        Math.floor(Date.now() / 1000)
    ) {
      throw new ConflictException(
        'Checkout session is no longer available',
      );
    }

    // Trả URL cho Frontend
    return {
      checkoutUrl: currentSession.url,
    };
  }
}