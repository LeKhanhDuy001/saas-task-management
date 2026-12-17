import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WORKSPACE_ROLES_KEY } from '../common/workspace-roles.decorator.js';
import { CustomerPortalController } from './customer-portal.controller.js';
import { CustomerPortalService } from './customer-portal.service.js';

describe('CustomerPortalController', () => {
  let controller: CustomerPortalController;
  let moduleRef: TestingModule | undefined;
  const service = { createSession: vi.fn() };
  const guard = { canActivate: () => true };
  const user = { id: 'user-1', email: 'owner@example.test', isVerified: true };
  const response = { portalUrl: 'https://billing.stripe.com/p/session/test_example' };
  beforeEach(async () => {
    vi.resetAllMocks();
    service.createSession.mockResolvedValue(response);
    moduleRef = await Test.createTestingModule({
      controllers: [CustomerPortalController],
      providers: [{ provide: CustomerPortalService, useValue: service }],
    }).overrideGuard(JwtAuthGuard).useValue(guard)
      .overrideGuard(WorkspaceMemberGuard).useValue(guard)
      .overrideGuard(WorkspaceRoleGuard).useValue(guard).compile();
    controller = moduleRef.get(CustomerPortalController);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });
  it('should delegate using the authenticated owner and route workspace', async () => {
    expect(await controller.createSession('workspace-1', user)).toEqual(response);
    expect(service.createSession).toHaveBeenCalledWith('workspace-1', user.id);
  });
  it('should require the OWNER workspace role', () => {
    expect(new Reflector().get(WORKSPACE_ROLES_KEY, CustomerPortalController)).toEqual(['OWNER']);
  });
});
