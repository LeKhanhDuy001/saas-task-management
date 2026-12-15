import { Controller, Header, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { AuthenticatedUser } from '../common/authenticated-user.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../common/workspace-roles.decorator.js';
import { CustomerPortalService } from './customer-portal.service.js';
import { PortalSessionResponseDto } from './dto/portal-session-response.dto.js';

@ApiTags('Billing')
@ApiBearerAuth()
@Controller('api/v1/workspaces/:workspaceId/billing/portal-session')
@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER')
export class CustomerPortalController {
  constructor(private readonly service: CustomerPortalService) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Create a Stripe Sandbox customer portal session' })
  @ApiCreatedResponse({ type: PortalSessionResponseDto })
  createSession(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PortalSessionResponseDto> {
    return this.service.createSession(workspaceId, user.id);
  }
}
