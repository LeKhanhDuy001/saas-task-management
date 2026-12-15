import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { taskFlag, taskPosition, taskText } from '../task-access/task-input.js';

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
    return this.prisma.list.findMany({ where: { boardId, board: { workspaceId } }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Post()
  async create(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string, @Body() body: Record<string, unknown> | undefined) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { boardId });
      return tx.list.create({ data: { boardId, name: taskText(body?.name, 'name'), position: taskPosition(body?.position) } });
    });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Patch(':listId')
  async update(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string, @Param('listId', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown> | undefined) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { boardId });
      if (body?.direction !== undefined) {
        const direction = body.direction;
        if (direction !== -1 && direction !== 1) throw new BadRequestException('Invalid direction');
        const columns = await tx.list.findMany({
          where: { boardId, isArchived: false },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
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
}
