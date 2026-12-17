import type { Prisma } from '../generated/prisma/client.js';

export const ENTITLEMENT_PORT = Symbol('ENTITLEMENT_PORT');

export interface EntitlementPort {
  getMemberLimit(
    workspaceId: string,
    transaction?: Pick<Prisma.TransactionClient, 'subscription'>,
  ): Promise<number>;

  getTaskLimits(
    workspaceId: string,
    transaction?: Pick<Prisma.TransactionClient, 'subscription'>,
  ): Promise<{
    maxBoards: number;
    maxStorageMb: number;
  }>;
}
