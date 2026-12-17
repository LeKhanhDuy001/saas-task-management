import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadGatewayException, ConflictException, ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { StripeService } from '../stripe/stripe.service.js';
import { CustomerPortalService } from './customer-portal.service.js';
import { PORTAL_REPOSITORY } from './repositories/portal-repository.interface.js';

describe('CustomerPortalService', () => {
  let service: CustomerPortalService;
  let moduleRef: TestingModule | undefined;
  const repository = { findOwnedWorkspace: vi.fn() };
  const stripe = { retrievePortalConfiguration: vi.fn(), createPortalSession: vi.fn() };
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const userId = 'user-1';
  const customerId = 'cus_test_123';
  const configurationId = 'bpc_test_123';
  const workspace = { id: workspaceId, stripeCustomerId: customerId };
  const configuration = {
    id: configurationId, active: true, livemode: false,
    login_page: { enabled: false },
    features: {
      customer_update: { enabled: false },
      subscription_update: { enabled: false },
      subscription_cancel: { enabled: true, mode: 'at_period_end', proration_behavior: 'none' },
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
    },
  };
  const session = { customer: customerId, configuration: configurationId, livemode: false,
    url: 'https://billing.stripe.com/p/session?secret=test_example' };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubEnv('APP_WEB_URL', 'http://localhost:5173');
    vi.stubEnv('STRIPE_PORTAL_CONFIGURATION_ID', configurationId);
    repository.findOwnedWorkspace.mockResolvedValue(workspace);
    stripe.retrievePortalConfiguration.mockResolvedValue(structuredClone(configuration));
    stripe.createPortalSession.mockResolvedValue(session);
    moduleRef = await Test.createTestingModule({
      providers: [CustomerPortalService, { provide: PORTAL_REPOSITORY, useValue: repository },
        { provide: StripeService, useValue: stripe }],
    }).compile();
    service = moduleRef.get(CustomerPortalService);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; vi.unstubAllEnvs(); });

  it('should create a session from the owned workspace and server configuration', async () => {
    expect(await service.createSession(workspaceId, userId)).toEqual({ portalUrl: session.url });
    expect(repository.findOwnedWorkspace).toHaveBeenCalledWith(workspaceId, userId);
    expect(repository.findOwnedWorkspace).toHaveBeenCalledTimes(2);
    expect(stripe.retrievePortalConfiguration).toHaveBeenCalledWith(configurationId);
    expect(stripe.createPortalSession).toHaveBeenCalledWith(customerId, configurationId,
      `http://localhost:5173/?billing=portal&workspaceId=${workspaceId}`);
  });
  it('should reject missing authentication', async () => {
    await expect(service.createSession(workspaceId, '')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.findOwnedWorkspace).not.toHaveBeenCalled();
  });
  it('should deny a workspace not owned by the caller', async () => {
    repository.findOwnedWorkspace.mockResolvedValue(null);
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(stripe.retrievePortalConfiguration).not.toHaveBeenCalled();
  });
  it('should reject a workspace without a linked customer', async () => {
    repository.findOwnedWorkspace.mockResolvedValue({ ...workspace, stripeCustomerId: null });
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ConflictException);
    expect(stripe.createPortalSession).not.toHaveBeenCalled();
  });
  it('should reject missing portal configuration', async () => {
    vi.stubEnv('STRIPE_PORTAL_CONFIGURATION_ID', '');
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(stripe.retrievePortalConfiguration).not.toHaveBeenCalled();
  });
  it('should reject an insecure remote frontend return URL', async () => {
    vi.stubEnv('APP_WEB_URL', 'http://example.com');
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(stripe.createPortalSession).not.toHaveBeenCalled();
  });
  it('should reject configuration allowing subscription changes', async () => {
    const invalid = structuredClone(configuration);
    invalid.features.subscription_update.enabled = true;
    stripe.retrievePortalConfiguration.mockResolvedValue(invalid);
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(stripe.createPortalSession).not.toHaveBeenCalled();
  });
  it('should reject immediate cancellation configuration', async () => {
    const invalid = structuredClone(configuration);
    invalid.features.subscription_cancel.mode = 'immediately';
    stripe.retrievePortalConfiguration.mockResolvedValue(invalid);
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('should reject live mode configuration', async () => {
    stripe.retrievePortalConfiguration.mockResolvedValue({ ...configuration, livemode: true });
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(stripe.createPortalSession).not.toHaveBeenCalled();
  });
  it('should reject a session with a mismatched customer', async () => {
    stripe.createPortalSession.mockResolvedValue({ ...session, customer: 'cus_other' });
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(BadGatewayException);
  });
  it('should reject a session on an untrusted host', async () => {
    stripe.createPortalSession.mockResolvedValue({ ...session, url: 'https://billing.stripe.com.evil.example/p/session' });
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(BadGatewayException);
  });
  it('should sanitize Stripe API errors', async () => {
    stripe.createPortalSession.mockRejectedValue(new Error('upstream sensitive information'));
    await expect(service.createSession(workspaceId, userId)).rejects.toThrow('Stripe portal is temporarily unavailable');
  });
  it('should withhold the portal URL when ownership changes during creation', async () => {
    repository.findOwnedWorkspace.mockResolvedValueOnce(workspace).mockResolvedValueOnce(null);
    await expect(service.createSession(workspaceId, userId)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
