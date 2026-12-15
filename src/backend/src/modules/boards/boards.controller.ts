import { TaskQuotaService } from '../task-access/task-quota.service.js';
import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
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
    const [items, total] = await this.prisma.$transaction([
      this.prisma.board.findMany({ where, orderBy: [{ position: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.board.count({ where }),
    ]);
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
    return this.prisma.$transaction(async (tx) => {
      await this.quota.board(tx, workspaceId);
      return tx.board.create({
        data: { workspaceId, createdBy, name: taskText(body?.name, 'name'), description: optionalText(body?.description, 'description'),
          lists: body?.defaultLists === true ? { create: [
            { name: 'Cần làm', position: 1 }, { name: 'Đang làm', position: 2 },
            { name: 'Chờ duyệt', position: 3 }, { name: 'Hoàn thành', position: 4 },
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
      if (body?.isArchived === false) {
        const current = await tx.board.findUniqueOrThrow({ where: { id } });
        if (current.isArchived) await this.quota.board(tx, workspaceId);
      }
      const [board] = await tx.board.updateManyAndReturn({
        where: { id, workspaceId, ...(body?.isArchived === false ? {} : { isArchived: false }) },
        data: {
          name: body?.name === undefined ? undefined : taskText(body.name, 'name'),
          description: optionalText(body?.description, 'description'),
          background: body?.background === null ? null : body?.background === undefined ? undefined : taskText(body.background, 'background'),
          isArchived: body?.isArchived === undefined ? undefined : taskFlag(body.isArchived, 'isArchived'),
        },
      });
      if (!board) throw new NotFoundException();
      return board;
    });
  }
}
