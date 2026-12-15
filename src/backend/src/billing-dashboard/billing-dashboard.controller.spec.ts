import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WORKSPACE_ROLES_KEY } from '../common/workspace-roles.decorator.js';
import { BillingDashboardController } from './billing-dashboard.controller.js';
import { BillingDashboardService } from './billing-dashboard.service.js';

describe('BillingDashboardController', () => {
  let controller: BillingDashboardController;
  let moduleRef: TestingModule | undefined;
  const service = { getDashboard: vi.fn() };
  const guard = { canActivate: () => true };
  const user = { id: 'user-1', email: 'user@example.test', isVerified: true };
  const response = { workspaceId: 'workspace-1', recentInvoices: [] };
  beforeEach(async () => {
    vi.resetAllMocks();
    service.getDashboard.mockResolvedValue(response);
    moduleRef = await Test.createTestingModule({ controllers: [BillingDashboardController], providers: [{ provide: BillingDashboardService, useValue: service }] })
      .overrideGuard(JwtAuthGuard).useValue(guard)
      .overrideGuard(WorkspaceMemberGuard).useValue(guard)
      .overrideGuard(WorkspaceRoleGuard).useValue(guard)
      .compile();
    controller = moduleRef.get(BillingDashboardController);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should pass the authenticated owner and workspace to the service', async () => {
    expect(await controller.getDashboard('workspace-1', user)).toEqual(response);
    expect(service.getDashboard).toHaveBeenCalledWith('workspace-1', 'user-1');
  });
  it('should declare the OWNER role requirement', () => {
    expect(new Reflector().get(WORKSPACE_ROLES_KEY, BillingDashboardController)).toEqual(['OWNER']);
  });
});
