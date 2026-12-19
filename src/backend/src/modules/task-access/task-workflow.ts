import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Prisma } from '../../generated/prisma/client.js';
import { optionalDate, taskText } from './task-input.js';

// The existing schema identifies lists by name/position, and cards by completedAt.
export function isTerminalList(name: string): boolean {
  const normalized = name.trim().normalize('NFC').toLocaleLowerCase('vi');
  return normalized === 'hoàn thành' || normalized === 'done';
}

export function taskBusinessDay(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function validateDueDate(value: unknown, previous?: Date | null): Date | null | undefined {
  const date = optionalDate(value, 'dueDate');
  if (typeof value === 'string') {
    const inputDay = value.slice(0, 10);
    const parsedDay = new Date(inputDay + 'T00:00:00.000Z');
    if (!Number.isFinite(parsedDay.getTime()) || parsedDay.toISOString().slice(0, 10) !== inputDay) {
      throw new BadRequestException('Invalid dueDate');
    }
  }
  // Existing overdue or undated cards may still be edited without changing their deadline.
  if (previous !== undefined && (date === undefined ||
    (date === null && previous === null) ||
    (date instanceof Date && previous instanceof Date &&
      date.toISOString().slice(0, 10) === previous.toISOString().slice(0, 10)))) {
    return date instanceof Date ? previous : date;
  }
  if (!date || date.toISOString().slice(0, 10) <= taskBusinessDay()) {
    throw new BadRequestException('Hạn chót phải sau ngày hiện tại');
  }
  return date;
}

export async function taskActorRole(tx: Prisma.TransactionClient, workspaceId: string, userId: string) {
  const membership = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: { select: { name: true } } },
  });
  const role = membership?.role.name.toUpperCase();
  if (role !== 'OWNER' && role !== 'ADMIN' && role !== 'MEMBER') {
    throw new ForbiddenException('Insufficient Workspace role');
  }
  return role;
}

export async function creationAssignees(
  tx: Prisma.TransactionClient, workspaceId: string, actorId: string, raw: unknown,
): Promise<string[]> {
  if (raw !== undefined && (!Array.isArray(raw) ||
    raw.some((id: unknown) => typeof id !== 'string' || !isUUID(id)))) {
    throw new BadRequestException('Invalid assigneeIds');
  }
  const ids = [...new Set((raw ?? []) as string[])];
  const role = await taskActorRole(tx, workspaceId, actorId);
  if (role === 'MEMBER') {
    if (ids.some((id) => id !== actorId)) {
      throw new ForbiddenException('Member chỉ được tự nhận công việc');
    }
    return [actorId];
  }
  if (ids.length > 0 && await tx.workspaceMember.count({
    where: { workspaceId, userId: { in: ids } },
  }) !== ids.length) {
    throw new NotFoundException('Người phụ trách không thuộc Workspace');
  }
  return ids;
}

// Call with the active list order, including the terminal list at the end.
export function isSequentialTaskTransition(
  lists: readonly { id: string; name: string }[], fromId: string, toId: string,
): boolean {
  const from = lists.findIndex((list) => list.id === fromId);
  const to = lists.findIndex((list) => list.id === toId);
  return from !== -1 && to !== -1 && !isTerminalList(lists[from].name) &&
    Math.abs(to - from) === 1;
}

export async function validateTransition(
  tx: Prisma.TransactionClient, workspaceId: string, boardId: string, actorId: string,
  card: { id: string; listId: string },
  listId: string, transitionNote: unknown, expectedListId?: unknown,
): Promise<void> {
  if (expectedListId !== undefined && expectedListId !== card.listId) {
    throw new ConflictException('Trạng thái đã thay đổi. Hãy tải lại công việc');
  }
  if (card.listId === listId) {
    if (transitionNote !== undefined) {
      throw new ConflictException('Công việc đã ở trạng thái này');
    }
    return; // Reordering is not a status change.
  }
  const columns = await tx.list.findMany({
    where: { boardId, isArchived: false, board: { workspaceId } },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true },
  });
  // Match ListsController.list(): the named completion column is always last.
  columns.sort((a, b) => Number(isTerminalList(a.name)) - Number(isTerminalList(b.name)));
  if (!isSequentialTaskTransition(columns, card.listId, listId)) {
    throw new ConflictException('Chỉ được chuyển công việc sang trạng thái liền kề');
  }
  const assignments = await tx.cardMember.findMany({
    where: { cardId: card.id, user: { memberships: { some: { workspaceId } } } },
    select: { userId: true },
  });
  if (assignments.length === 0) {
    throw new ConflictException('Cần gán người phụ trách trước khi chuyển trạng thái');
  }
  if (await taskActorRole(tx, workspaceId, actorId) === 'MEMBER' &&
    !assignments.some((assignment) => assignment.userId === actorId)) {
    throw new ForbiddenException('Member chỉ được chuyển trạng thái công việc mình phụ trách');
  }
  // Every actual status change requires a new note, even if a description exists.
  if (typeof transitionNote !== 'string' || !transitionNote.trim()) {
    throw new ConflictException('Cần nhập ghi chú chuyển trạng thái');
  }
  const note = taskText(transitionNote, 'transitionNote', 1000);
  const from = columns.find((column) => column.id === card.listId)!;
  const to = columns.find((column) => column.id === listId)!;
  // The caller holds the board lock and uses the same transaction for the move.
  // A failed move therefore cannot leave an orphan transition comment.
  await tx.comment.create({ data: {
    cardId: card.id, userId: actorId,
    content: `Chuyển trạng thái: ${from.name} → ${to.name}\n${note}`,
  } });
}
