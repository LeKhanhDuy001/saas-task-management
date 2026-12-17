export const PORTAL_REPOSITORY = Symbol('PORTAL_REPOSITORY');

export interface PortalWorkspace {
  id: string;
  stripeCustomerId: string | null;
}

export interface IPortalRepository {
  findOwnedWorkspace(workspaceId: string, userId: string): Promise<PortalWorkspace | null>;
}
