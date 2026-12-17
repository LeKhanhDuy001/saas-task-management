import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/authenticated-user.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../common/workspace-roles.decorator.js';
import { PaymentListResponseDto } from './dto/payment-response.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('Payments')
@ApiBearerAuth()
@Controller('api/v1/workspaces/:workspaceId/invoices/:invoiceId/payments')
@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER')
export class PaymentsController {
  constructor(private readonly service: PaymentsService) {}

  @Get()
  @ApiOkResponse({ type: PaymentListResponseDto })
  list(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentListResponseDto> {
    return this.service.list(workspaceId, user.id, invoiceId);
  }

  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Import verified Stripe invoice payments; never charge the customer' })
  @ApiOkResponse({ type: PaymentListResponseDto })
  synchronize(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentListResponseDto> {
    return this.service.synchronize(workspaceId, user.id, invoiceId);
  }
}
