import { ConflictException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';

// Serialize project writes in the same scope as the existing board quota.
export async function lockTaskWorkspace(tx: Prisma.TransactionClient, workspaceId: string) {
  await tx.$queryRaw(Prisma.sql`
    SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE
  `);
}

export async function assertUniqueBoardName(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  name: string,
  exceptId?: string,
) {
  await lockTaskWorkspace(tx, workspaceId);
  const exclude = exceptId ? Prisma.sql`AND id <> ${exceptId}::uuid` : Prisma.empty;
  const matches = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM boards
    WHERE workspace_id = ${workspaceId}::uuid
      AND lower(btrim(name)) = lower(btrim(${name}))
      ${exclude}
    LIMIT 1
  `);
  if (matches.length) throw new ConflictException('Tên dự án đã tồn tại trong Workspace.');
}

// The caller holds lockTaskBoard for this board throughout the transaction.
// Check every list and card, including archived and completed records.
export async function assertUniqueCardTitle(
  tx: Prisma.TransactionClient,
  boardId: string,
  title: string,
  exceptId?: string,
) {
  const exclude = exceptId ? Prisma.sql`AND c.id <> ${exceptId}::uuid` : Prisma.empty;
  const matches = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT c.id FROM cards c JOIN lists l ON l.id = c.list_id
    WHERE l.board_id = ${boardId}::uuid
      AND lower(btrim(c.title)) = lower(btrim(${title}))
      ${exclude}
    LIMIT 1
  `);
  if (matches.length) throw new ConflictException('Tên công việc đã tồn tại trong dự án.');
}
