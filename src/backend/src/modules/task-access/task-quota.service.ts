import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { ENTITLEMENT_PORT, type EntitlementPort } from '../../billing/entitlement.port.js';
import { Prisma } from '../../generated/prisma/client.js';

@Injectable()
export class TaskQuotaService {
  constructor(@Inject(ENTITLEMENT_PORT) private readonly plans: EntitlementPort) {}

  private async limits(tx: Prisma.TransactionClient, workspaceId: string) {
    await tx.$queryRaw(Prisma.sql`
      SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE
    `);
    return this.plans.getTaskLimits(workspaceId, tx);
  }

  async board(tx: Prisma.TransactionClient, workspaceId: string) {
    const { maxBoards } = await this.limits(tx, workspaceId);
    const count = await tx.board.count({ where: { workspaceId, isArchived: false } });
    if (count >= maxBoards) throw new ConflictException('Workspace board limit reached');
  }

  async storage(tx: Prisma.TransactionClient, workspaceId: string, bytes: number) {
    const { maxStorageMb } = await this.limits(tx, workspaceId);
    const used = await tx.attachment.aggregate({
      where: { card: { list: { board: { workspaceId } } } },
      _sum: { fileSize: true },
    });
    if ((used._sum.fileSize ?? 0n) + BigInt(bytes) > BigInt(maxStorageMb) * 1048576n) {
      throw new ConflictException('Workspace storage limit reached');
    }
  }
}
