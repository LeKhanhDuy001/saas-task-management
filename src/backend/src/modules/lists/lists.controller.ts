import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { taskFlag, taskPosition, taskText } from '../task-access/task-input.js';
import { isTerminalList } from '../task-access/task-workflow.js';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../../common/workspace-roles.decorator.js';

@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER', 'ADMIN', 'MEMBER')
@Controller('api/v1/workspaces/:workspaceId/boards/:boardId/lists')
export class ListsController {
  constructor(private readonly prisma: PrismaService) {}

  private async requireBoard(id: string, workspaceId: string) {
    const board = await this.prisma.board.findFirst({ where: { id, workspaceId }, select: { id: true } });
    if (!board) throw new NotFoundException();
  }

  @Get()
  async list(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string) {
    await this.requireBoard(boardId, workspaceId);
    const columns = await this.prisma.list.findMany({
      where: { boardId, board: { workspaceId } },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { cards: true } } },
    });
    return columns.sort((a, b) => Number(isTerminalList(a.name)) - Number(isTerminalList(b.name)))
      .map(({ _count, ...column }) => ({
        ...column,
        cardCount: _count.cards,
        canDelete: !column.isDefault && !isTerminalList(column.name) && _count.cards === 0,
      }));
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Post()
  async create(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string, @Body() body: Record<string, unknown> | undefined) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { boardId });
      const name = taskText(body?.name, 'name');
      if (isTerminalList(name)) {
        const columns = await tx.list.findMany({ where: { boardId, isArchived: false }, select: { name: true } });
        if (columns.some((column) => isTerminalList(column.name))) {
          throw new ConflictException('Dự án đã có trạng thái Hoàn thành');
        }
      }
      return tx.list.create({ data: { boardId, name, position: taskPosition(body?.position) } });
    });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Patch(':listId')
  async update(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string, @Param('listId', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown> | undefined) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { boardId });
      const current = await tx.list.findFirst({ where: { id, boardId } });
      if (!current) throw new NotFoundException();
      if (isTerminalList(current.name)) {
        throw new ConflictException('Không thể sửa hoặc lưu trữ cột Hoàn thành');
      }
      if (current.isDefault && body?.isArchived === true) {
        throw new ConflictException('Không thể lưu trữ cột mặc định');
      }
      if (typeof body?.name === 'string' && isTerminalList(body.name)) {
        throw new ConflictException('Hãy tạo cột Hoàn thành riêng, không đổi tên cột đang dùng');
      }
      if (body?.direction !== undefined) {
        const direction = body.direction;
        if (direction !== -1 && direction !== 1) throw new BadRequestException('Invalid direction');
        const columns = (await tx.list.findMany({
          where: { boardId, isArchived: false },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        })).filter((column) => !isTerminalList(column.name));
        const index = columns.findIndex((list) => list.id === id);
        if (index < 0) throw new NotFoundException();
        const neighbor = index + direction;
        if (neighbor >= 0 && neighbor < columns.length) {
          [columns[index], columns[neighbor]] = [columns[neighbor], columns[index]];
          for (const [i, list] of columns.entries()) {
            if (!list.position.equals(i + 1)) {
              await tx.list.update({ where: { id: list.id }, data: { position: i + 1 } });
            }
          }
        }
        return tx.list.findUniqueOrThrow({ where: { id } });
      }
      const [list] = await tx.list.updateManyAndReturn({
        where: { id, boardId, board: { workspaceId } },
        data: {
          name: body?.name === undefined ? undefined : taskText(body.name, 'name'),
          position: body?.position === undefined ? undefined : taskPosition(body.position),
          isArchived: body?.isArchived === undefined ? undefined : taskFlag(body.isArchived, 'isArchived'),
        },
      });
      if (!list) throw new NotFoundException();
      return list;
    });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Delete(':listId')
  @HttpCode(204)
  async remove(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string, @Param('listId', ParseUUIDPipe) id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // The same lock is used by card creation, movement and other list writes.
      await lockTaskBoard(tx, workspaceId, { boardId });
      const current = await tx.list.findFirst({ where: { id, boardId } });
      if (!current) throw new NotFoundException();
      if (current.isDefault || isTerminalList(current.name)) {
        throw new ConflictException('Không thể xóa cột mặc định hoặc cột Hoàn thành');
      }
      const result = await tx.list.deleteMany({
        where: { id, boardId, isDefault: false, cards: { none: {} } },
      });
      if (result.count !== 1) {
        throw new ConflictException('Cột vẫn còn công việc, không thể xóa');
      }
    });
  }
}
