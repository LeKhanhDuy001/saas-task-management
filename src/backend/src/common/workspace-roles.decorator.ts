import { SetMetadata } from '@nestjs/common';

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER';
export const WORKSPACE_ROLES_KEY = 'workspace_roles';

export const WorkspaceRoles = (...roles: WorkspaceRole[]) =>
  SetMetadata(WORKSPACE_ROLES_KEY, roles);
