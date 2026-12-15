import { ApiProperty } from '@nestjs/swagger';
import { InvoiceResponseDto } from '../../invoices/dto/invoice-response.dto.js';

export class DashboardPlanDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Pro' }) name!: string;
  @ApiProperty({ example: '9.99' }) price!: string;
  @ApiProperty({ example: 'USD' }) currency!: string;
  @ApiProperty({ example: 'monthly' }) billingCycle!: string;
  @ApiProperty() maxMembers!: number;
  @ApiProperty() maxBoards!: number;
  @ApiProperty() maxStorageMb!: number;
  @ApiProperty() advancedDashboard!: boolean;
}

export class DashboardSubscriptionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) planId!: string;
  @ApiProperty() planName!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) currentPeriodStart!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) currentPeriodEnd!: string | null;
  @ApiProperty() cancelAtPeriodEnd!: boolean;
}

export class DashboardUsageDto {
  @ApiProperty() members!: number;
  @ApiProperty() boards!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Not measured by this module' }) storageUsedMb!: number | null;
}

export class BillingDashboardResponseDto {
  @ApiProperty({ format: 'uuid' }) workspaceId!: string;
  @ApiProperty() workspaceName!: string;
  @ApiProperty({ type: DashboardPlanDto }) effectivePlan!: DashboardPlanDto;
  @ApiProperty({ type: DashboardSubscriptionDto, nullable: true, description: 'Most recently created local subscription, not an entitlement decision' }) subscription!: DashboardSubscriptionDto | null;
  @ApiProperty({ type: DashboardUsageDto }) usage!: DashboardUsageDto;
  @ApiProperty() hasStripeCustomer!: boolean;
  @ApiProperty() invoiceCount!: number;
  @ApiProperty({ type: [InvoiceResponseDto] }) recentInvoices!: InvoiceResponseDto[];
  @ApiProperty({ format: 'date-time' }) asOf!: string;
}
