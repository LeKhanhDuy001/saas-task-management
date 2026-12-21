import { TaskQuotaService } from '../task-access/task-quota.service.js';
import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { assertUniqueBoardName } from '../task-access/task-names.js';
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { optionalText, taskFlag, taskPage, taskText } from '../task-access/task-input.js';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../../common/workspace-roles.decorator.js';
import { CurrentUser } from '../../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/authenticated-user.js';

@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER', 'ADMIN', 'MEMBER')
@Controller('api/v1/workspaces/:workspaceId/boards')
export class BoardsController {
  constructor(private readonly prisma: PrismaService, private readonly quota: TaskQuotaService) {}

  @Get()
  async list(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Query('page') rawPage?: string,
    @Query('pageSize') rawPageSize?: string,
  ) {
    const page = taskPage(rawPage, 1, 1000000);
    const pageSize = taskPage(rawPageSize, 20, 100);
    const where = { workspaceId };
    const [boards, total] = await this.prisma.$transaction([
      this.prisma.board.findMany({
        where,
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          _count: {
            select: {
              lists: { where: { cards: { some: {} } } },
              labels: { where: { cards: { some: {} } } },
            },
          },
        },
      }),
      this.prisma.board.count({ where }),
    ]);
    // Count every remaining card, including cards in archived lists and archived cards.
    const items = boards.map(({ _count, ...board }) => ({
      ...board,
      canDelete: _count.lists === 0 && _count.labels === 0,
    }));
    return { items, total, page, pageSize };
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Post()
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Body() body: Record<string, unknown> | undefined,
  ) {
    const createdBy = actor.id;
    const name = taskText(body?.name, 'name');
    return this.prisma.$transaction(async (tx) => {
      await assertUniqueBoardName(tx, workspaceId, name);
      await this.quota.board(tx, workspaceId);
      return tx.board.create({
        data: { workspaceId, createdBy, name, description: optionalText(body?.description, 'description'),
          lists: body?.defaultLists === true ? { create: [
            { name: 'Cần làm', position: 1, isDefault: true }, { name: 'Đang làm', position: 2, isDefault: true },
            { name: 'Chờ duyệt', position: 3, isDefault: true }, { name: 'Hoàn thành', position: 4, isDefault: true },
          ] } : undefined,
        },
      });
    });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Patch(':boardId')
  async update(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('boardId', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown> | undefined,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { boardId: id }, body?.isArchived === false);
      const current = await tx.board.findUniqueOrThrow({ where: { id } });
      const name = body?.name === undefined ? undefined : taskText(body.name, 'name');
      // Do not block unrelated edits to pre-existing duplicate records.
      if (name !== undefined && name !== current.name) {
        await assertUniqueBoardName(tx, workspaceId, name, id);
      }
      if (body?.isArchived === false && current.isArchived) {
        await this.quota.board(tx, workspaceId);
      }
      const [board] = await tx.board.updateManyAndReturn({
        where: { id, workspaceId, ...(body?.isArchived === false ? {} : { isArchived: false }) },
        data: {
          name,
          description: optionalText(body?.description, 'description'),
          background: body?.background === null ? null : body?.background === undefined ? undefined : taskText(body.background, 'background'),
          isArchived: body?.isArchived === undefined ? undefined : taskFlag(body.isArchived, 'isArchived'),
        },
      });
      if (!board) throw new NotFoundException();
      return board;
    });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Delete(':boardId')
  @HttpCode(204)
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('boardId', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown> | undefined,
  ): Promise<void> {
    const reason = taskText(body?.reason, 'reason', 1000);
    const rawConfirmation = body?.confirmation;
    const confirmation = typeof rawConfirmation === 'string'
      ? rawConfirmation.trim()
      : '';
    if (!confirmation || confirmation.length > 255) {
      throw new BadRequestException('Nhập tên dự án để xác nhận');
    }

    await this.prisma.$transaction(async (tx) => {
      // The same board lock is acquired by card creation and other mutations.
      // Empty boards can be deleted, even if they previously contained cards.
      await lockTaskBoard(tx, workspaceId, { boardId: id }, true);
      const board = await tx.board.findFirst({ where: { id, workspaceId } });
      if (!board) throw new NotFoundException();
      if (confirmation !== board.name) {
        throw new BadRequestException('Tên dự án xác nhận không chính xác');
      }
      // History is retained but is not a deletion restriction. Check actual cards
      // without filtering out archived cards/lists. Unused project labels and
      // empty lists can cascade-delete; linked labels are protected as a safeguard.
      const result = await tx.board.deleteMany({
        where: {
          id,
          workspaceId,
          lists: { none: { cards: { some: {} } } },
          labels: { none: { cards: { some: {} } } },
        },
      });
      if (result.count !== 1) {
        throw new ConflictException('Dự án vẫn còn công việc hoặc nhãn đang được sử dụng. Không thể xóa.');
      }

      // No foreign key to Board: the audit snapshot must survive its deletion.
      await tx.boardDeletionLog.create({
        data: {
          workspaceId,
          boardId: id,
          boardName: board.name,
          deletedBy: actor.id,
          reason,
        },
      });
    });
  }
}
