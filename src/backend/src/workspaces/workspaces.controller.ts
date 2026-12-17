import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/authenticated-user.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../common/workspace-roles.decorator.js';
import { AcceptInvitationDto } from './dto/accept-invitation.dto.js';
import { ChangeMemberRoleDto } from './dto/change-member-role.dto.js';
import { CreateWorkspaceDto } from './dto/create-workspace.dto.js';
import { DeleteWorkspaceDto } from './dto/delete-workspace.dto.js';
import { InviteMemberDto } from './dto/invite-member.dto.js';
import { TransferOwnershipDto } from './dto/transfer-ownership.dto.js';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto.js';
import { WorkspacesService } from './workspaces.service.js';
import { ApiBearerAuth } from '@nestjs/swagger';

@ApiBearerAuth()
@Controller('api/v1/workspaces')
@UseGuards(JwtAuthGuard)
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.workspaces.list(user);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateWorkspaceDto,
  ) {
    return this.workspaces.create(user, input);
  }

  @Get(':workspaceId/members')
  @UseGuards(WorkspaceMemberGuard)
  members(@Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    return this.workspaces.members(workspaceId);
  }

  @Post(':workspaceId/invitations')
  @UseGuards(WorkspaceRoleGuard)
  @WorkspaceRoles('OWNER', 'ADMIN')
  invite(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: InviteMemberDto,
  ) {
    return this.workspaces.invite(workspaceId, user, input);
  }

  @Patch(':workspaceId/members/:userId/role')
  @UseGuards(WorkspaceRoleGuard)
  @WorkspaceRoles('OWNER', 'ADMIN')
  changeMemberRole(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: ChangeMemberRoleDto,
  ) {
    return this.workspaces.changeMemberRole(
      workspaceId,
      actor,
      userId,
      input.role,
    );
  }

  @Delete(':workspaceId/members/:userId')
  @UseGuards(WorkspaceRoleGuard)
  @WorkspaceRoles('OWNER', 'ADMIN')
  removeMember(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.workspaces.removeMember(workspaceId, actor, userId);
  }

  @Post(':workspaceId/leave')
  leave(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.workspaces.leave(workspaceId, user);
  }

  @Post(':workspaceId/transfer-ownership')
  @UseGuards(WorkspaceRoleGuard)
  @WorkspaceRoles('OWNER')
  transferOwnership(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: TransferOwnershipDto,
  ) {
    return this.workspaces.transferOwnership(
      workspaceId,
      user,
      input.userId,
    );
  }

  @Patch(':workspaceId')
  @UseGuards(WorkspaceRoleGuard)
  @WorkspaceRoles('OWNER', 'ADMIN')
  update(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Body() input: UpdateWorkspaceDto,
  ) {
    return this.workspaces.update(workspaceId, input);
  }

  @Delete(':workspaceId')
  @UseGuards(WorkspaceRoleGuard)
  @WorkspaceRoles('OWNER')
  delete(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Body() input: DeleteWorkspaceDto,
  ) {
    return this.workspaces.delete(workspaceId, input.confirmation);
  }
}

@ApiBearerAuth()
@Controller('api/v1/invitations')
@UseGuards(JwtAuthGuard)
export class WorkspaceInvitationsController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Post('accept')
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: AcceptInvitationDto,
  ) {
    return this.workspaces.acceptInvitation(user, input.token);
  }
}
