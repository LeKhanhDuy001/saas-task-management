import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { ENTITLEMENT_PORT } from '../billing/entitlement.port.js';
import { PrismaEntitlementAdapter } from '../billing/prisma-entitlement.adapter.js';
import {
  WorkspaceInvitationsController,
  WorkspacesController,
} from './workspaces.controller.js';
import { WorkspacesService } from './workspaces.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [WorkspacesController, WorkspaceInvitationsController],
  providers: [
    WorkspacesService,
    WorkspaceMemberGuard,
    WorkspaceRoleGuard,
    { provide: ENTITLEMENT_PORT, useClass: PrismaEntitlementAdapter },
  ],
})
export class WorkspacesModule {}
