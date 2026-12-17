import type { BillingDashboardResponseDto } from '../dto/billing-dashboard-response.dto.js';

export const BILLING_DASHBOARD_REPOSITORY = Symbol('BILLING_DASHBOARD_REPOSITORY');

export interface IBillingDashboardRepository {
  findForOwner(workspaceId: string, userId: string): Promise<BillingDashboardResponseDto | null>;
}
