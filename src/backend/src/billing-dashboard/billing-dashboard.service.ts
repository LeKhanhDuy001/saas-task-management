import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { BILLING_DASHBOARD_REPOSITORY } from './repositories/billing-dashboard-repository.interface.js';
import type { IBillingDashboardRepository } from './repositories/billing-dashboard-repository.interface.js';
import type { BillingDashboardResponseDto } from './dto/billing-dashboard-response.dto.js';

@Injectable()
export class BillingDashboardService {
  constructor(
    @Inject(BILLING_DASHBOARD_REPOSITORY)
    private readonly repository: IBillingDashboardRepository,
  ) {}

  async getDashboard(workspaceId: string, userId: string): Promise<BillingDashboardResponseDto> {
    if (!userId) throw new UnauthorizedException('Authentication required');
    const result = await this.repository.findForOwner(workspaceId, userId);
    if (!result) throw new ForbiddenException('Workspace owner access is required');
    return result;
  }
}
