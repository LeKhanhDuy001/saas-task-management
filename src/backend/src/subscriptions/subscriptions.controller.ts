import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';

import {
  ApiBearerAuth,
  ApiTags,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';

import { CurrentUser } from '../common/current-user.decorator.js';

import type { AuthenticatedUser } from '../common/authenticated-user.js';

import { SubscriptionsService } from './subscriptions.service.js';

import type {
  SubscriptionResponseDto,
} from './dto/subscription-response.dto.js';

@ApiTags('Subscriptions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/workspaces/:workspaceId/subscription')
export class SubscriptionsController {
  constructor(
    private readonly subscriptionsService:
      SubscriptionsService,
  ) {}

  @Get()
  findCurrent(
    @Param('workspaceId', ParseUUIDPipe)
    workspaceId: string,

    @CurrentUser()
    user: AuthenticatedUser,
  ): Promise<SubscriptionResponseDto> {
    return this.subscriptionsService.findCurrent(
      workspaceId,
      user.id,
    );
  }
}