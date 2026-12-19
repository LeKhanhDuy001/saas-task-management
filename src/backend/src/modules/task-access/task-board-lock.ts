import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { isTerminalList } from './task-workflow.js';

type Resource = { boardId: string } | { listId: string } | { cardId: string };

export async function lockTaskBoard(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  resource: Resource,
  allowArchived = false,
) {
  let boardId: string | undefined;
  if ('boardId' in resource) {
    boardId = resource.boardId;
  } else if ('listId' in resource) {
    const list = await tx.list.findFirst({
      where: { id: resource.listId, board: { workspaceId } },
      select: { boardId: true },
    });
    boardId = list?.boardId;
  } else {
    const card = await tx.card.findFirst({
      where: { id: resource.cardId, list: { board: { workspaceId } } },
      select: { list: { select: { boardId: true } } },
    });
    boardId = card?.list.boardId;
  }
  if (!boardId) throw new NotFoundException();
  const [board] = await tx.$queryRaw<{ is_archived: boolean }[]>(Prisma.sql`
    SELECT is_archived FROM boards
    WHERE id = ${boardId}::uuid AND workspace_id = ${workspaceId}::uuid
    FOR UPDATE
  `);
  if (!board) throw new NotFoundException();
  if (board.is_archived && !allowArchived) throw new ConflictException('Board is archived');
  // Read after acquiring the board lock: concurrent completion cannot race a mutation.
  if ('cardId' in resource) {
    const card = await tx.card.findFirst({
      where: { id: resource.cardId, list: { boardId } },
      select: { completedAt: true, list: { select: { name: true } } },
    });
    if (!card) throw new NotFoundException();
    if (card.completedAt || isTerminalList(card.list.name)) {
      throw new ConflictException('Công việc đã hoàn thành và bị khóa');
    }
  }
  return boardId;
}
