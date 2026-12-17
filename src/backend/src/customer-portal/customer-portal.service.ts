import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { StripeService } from '../stripe/stripe.service.js';
import type { PortalSessionResponseDto } from './dto/portal-session-response.dto.js';
import { PORTAL_REPOSITORY } from './repositories/portal-repository.interface.js';
import type { IPortalRepository } from './repositories/portal-repository.interface.js';

@Injectable()
export class CustomerPortalService {
  constructor(
    @Inject(PORTAL_REPOSITORY) private readonly repository: IPortalRepository,
    private readonly stripeService: StripeService,
  ) {}

  async createSession(workspaceId: string, userId: string): Promise<PortalSessionResponseDto> {
    if (!userId) throw new UnauthorizedException('Authentication is required');

    const workspace = await this.repository.findOwnedWorkspace(workspaceId, userId);
    if (!workspace) throw new ForbiddenException('Workspace owner access is required');

    const customerId = workspace.stripeCustomerId;
    if (!customerId || !/^cus_[A-Za-z0-9_]+$/.test(customerId)) {
      throw new ConflictException('Workspace has no linked Stripe customer');
    }

    const configurationId = process.env.STRIPE_PORTAL_CONFIGURATION_ID?.trim();
    if (!configurationId || !/^bpc_[A-Za-z0-9_]+$/.test(configurationId)) {
      throw new ServiceUnavailableException('Stripe portal configuration is missing or invalid');
    }
    const returnUrl = this.buildReturnUrl(workspaceId);

    // A dedicated Sandbox configuration prevents unsupported plan/quantity changes.
    const configuration = await this.stripeCall(() =>
      this.stripeService.retrievePortalConfiguration(configurationId),
    );
    const features = configuration.features;
    if (
      configuration.id !== configurationId ||
      configuration.livemode !== false ||
      configuration.active !== true ||
      configuration.login_page.enabled !== false ||
      features.customer_update.enabled !== false ||
      features.subscription_update.enabled !== false ||
      features.subscription_cancel.enabled !== true ||
      features.subscription_cancel.mode !== 'at_period_end' ||
      features.subscription_cancel.proration_behavior !== 'none' ||
      features.payment_method_update.enabled !== true ||
      features.invoice_history.enabled !== true
    ) {
      throw new ServiceUnavailableException('Stripe portal configuration is incompatible with TaskFlow');
    }

    const session = await this.stripeCall(() =>
      this.stripeService.createPortalSession(customerId, configurationId, returnUrl),
    );
    if (
      session.livemode !== false ||
      session.customer !== customerId ||
      session.configuration !== configurationId ||
      !this.isTrustedPortalUrl(session.url)
    ) {
      throw new BadGatewayException('Invalid Stripe portal session');
    }
    // Recheck local ownership and customer linkage after the external call.
    const current = await this.repository.findOwnedWorkspace(workspaceId, userId);
    if (!current || current.stripeCustomerId !== customerId) {
      throw new ForbiddenException('Workspace billing access has changed');
    }
    return { portalUrl: session.url };
  }

  private buildReturnUrl(workspaceId: string): string {
    const raw = process.env.APP_WEB_URL?.trim();
    if (!raw) throw new ServiceUnavailableException('APP_WEB_URL is not configured');
    try {
      const base = new URL(raw);
      const localHttp = base.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
      if ((base.protocol !== 'https:' && !localHttp) || base.username || base.password) {
        throw new Error('Invalid frontend URL');
      }
      const url = new URL('/', base);
      url.searchParams.set('billing', 'portal');
      url.searchParams.set('workspaceId', workspaceId);
      return url.toString();
    } catch {
      throw new ServiceUnavailableException('APP_WEB_URL is invalid');
    }
  }

  private isTrustedPortalUrl(value: string): boolean {
    try {
      const url = new URL(value);
      return url.origin === 'https://billing.stripe.com' &&
        !url.username && !url.password &&
        (url.pathname === '/p/session' || url.pathname.startsWith('/p/session/'));
    } catch {
      return false;
    }
  }

  private async stripeCall<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      // Never expose upstream details or a portal URL to clients/logs.
      throw new BadGatewayException('Stripe portal is temporarily unavailable');
    }
  }
}
