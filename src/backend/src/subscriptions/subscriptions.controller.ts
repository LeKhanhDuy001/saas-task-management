import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SubscriptionsService } from './subscriptions.service.js';
import { SubscriptionAuthPendingGuard,} from './guards/subscription-auth-pending.guard.js';
import type { SubscriptionResponseDto,} from './dto/subscription-response.dto.js';

interface AuthenticatedRequest {
  user?: {
    sub: string;
  };
}

@Controller('api/v1/workspaces/:workspaceId/subscription')
@UseGuards(SubscriptionAuthPendingGuard)
export class SubscriptionsController {
  constructor(
    private readonly subscriptionsService:
      SubscriptionsService,
  ) {}

  @Get()
  findCurrent(
    @Param('workspaceId', ParseUUIDPipe)
    workspaceId: string,

    @Req()
    request: AuthenticatedRequest,
  ): Promise<SubscriptionResponseDto> {
    return this.subscriptionsService.findCurrent(
      workspaceId,
      request.user?.sub,
    );
  }
}
