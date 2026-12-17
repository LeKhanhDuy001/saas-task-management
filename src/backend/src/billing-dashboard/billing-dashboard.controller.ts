import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../common/workspace-roles.decorator.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/authenticated-user.js';
import { BillingDashboardResponseDto } from './dto/billing-dashboard-response.dto.js';
import { BillingDashboardService } from './billing-dashboard.service.js';

@ApiTags('Billing Dashboard')
@ApiBearerAuth()
@Controller('api/v1/workspaces/:workspaceId/billing/dashboard')
@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER')
export class BillingDashboardController {
  constructor(private readonly service: BillingDashboardService) {}

  @Get()
  @ApiOkResponse({ type: BillingDashboardResponseDto })
  getDashboard(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<BillingDashboardResponseDto> {
    return this.service.getDashboard(workspaceId, user.id);
  }
}
