import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingDashboardService } from './billing-dashboard.service.js';
import { BILLING_DASHBOARD_REPOSITORY } from './repositories/billing-dashboard-repository.interface.js';
import type { BillingDashboardResponseDto } from './dto/billing-dashboard-response.dto.js';

describe('BillingDashboardService', () => {
  let service: BillingDashboardService;
  let moduleRef: TestingModule | undefined;
  const repository = { findForOwner: vi.fn() };
  const response: BillingDashboardResponseDto = {
    workspaceId: 'workspace-1', workspaceName: 'TaskFlow',
    effectivePlan: { id: 'plan-free', name: 'Free', price: '0.00', currency: 'USD', billingCycle: 'monthly', maxMembers: 3, maxBoards: 3, maxStorageMb: 100, advancedDashboard: false },
    subscription: null, usage: { members: 1, boards: 0, storageUsedMb: null },
    hasStripeCustomer: false, invoiceCount: 0, recentInvoices: [], asOf: '2026-12-15T00:00:00.000Z',
  };
  beforeEach(async () => {
    vi.resetAllMocks();
    repository.findForOwner.mockResolvedValue(response);
    moduleRef = await Test.createTestingModule({ providers: [BillingDashboardService, { provide: BILLING_DASHBOARD_REPOSITORY, useValue: repository }] }).compile();
    service = moduleRef.get(BillingDashboardService);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should return the scoped dashboard snapshot', async () => {
    expect(await service.getDashboard('workspace-1', 'user-1')).toEqual(response);
    expect(repository.findForOwner).toHaveBeenCalledWith('workspace-1', 'user-1');
  });
  it('should reject a missing authenticated user', async () => {
    await expect(service.getDashboard('workspace-1', '')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.findForOwner).not.toHaveBeenCalled();
  });
  it('should reject access when the owner check fails', async () => {
    repository.findForOwner.mockResolvedValue(null);
    await expect(service.getDashboard('workspace-1', 'user-1')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
