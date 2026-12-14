import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiCreatedResponse, } from '@nestjs/swagger';
import { BillingService } from './billing.service.js';
import { CreateCheckoutSessionDto } from './dto/create-checkout-session.dto.js';
import { CheckoutSessionResponseDto } from './dto/checkout-session-response.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../common/workspace-roles.decorator.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/authenticated-user.js';

@ApiTags('Billing')
@ApiBearerAuth()

@Controller(
  'api/v1/workspaces/:workspaceId/billing',
)

@UseGuards(
  JwtAuthGuard,
  WorkspaceMemberGuard,
  WorkspaceRoleGuard,
)
export class BillingController {

  constructor(
    private readonly billingService:
      BillingService,
  ) {}

  @Post('checkout-session')

  @WorkspaceRoles('OWNER')

  @ApiCreatedResponse({
    type: CheckoutSessionResponseDto,
  })

  createCheckoutSession(
    @Param('workspaceId', ParseUUIDPipe)
    workspaceId: string,
    @Body()
    dto: CreateCheckoutSessionDto,
    @CurrentUser()
    user: AuthenticatedUser,

  ): Promise<CheckoutSessionResponseDto> {

    return this.billingService
      .createCheckoutSession(
        workspaceId,
        dto.planId,
        user.id,
      );
  }
}