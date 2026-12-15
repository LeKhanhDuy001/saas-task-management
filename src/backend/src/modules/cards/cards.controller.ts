import { isUUID } from 'class-validator';
import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { optionalDate, optionalText, taskFlag, taskPage, taskPosition, taskText } from '../task-access/task-input.js';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../../common/workspace-roles.decorator.js';
import { CurrentUser } from '../../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/authenticated-user.js';

@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER', 'ADMIN', 'MEMBER')
@Controller('api/v1/workspaces/:workspaceId')
export class CardsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cards')
  async list(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Query('boardId', new ParseUUIDPipe({ optional: true })) boardId?: string,
    @Query('page') rawPage?: string,
    @Query('pageSize') rawPageSize?: string,
  ) {
    if (boardId && !await this.prisma.board.findFirst({ where: { id: boardId, workspaceId } })) {
      throw new NotFoundException();
    }
    const page = taskPage(rawPage, 1, 1000000);
    const pageSize = taskPage(rawPageSize, 20, 100);
    const where = { list: { board: { workspaceId, id: boardId } } };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.card.findMany({ where, include: { members: { select: { user: { select: { id: true, fullName: true } } } } }, orderBy: [{ position: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.card.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  @Get('cards/:cardId')
  async get(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string) {
    const card = await this.prisma.card.findFirst({ where: { id, list: { board: { workspaceId } } }, include: {
      comments: { orderBy: { createdAt: 'asc' } },
      checklists: { orderBy: [{ position: 'asc' }, { id: 'asc' }], include: {
        items: { orderBy: [{ position: 'asc' }, { id: 'asc' }] },
      } },
      labels: { include: { label: true } },
      members: { select: { userId: true } },
      attachments: { select: { id: true, fileName: true, mimeType: true, uploadedBy: true } },
    } });
    if (!card) throw new NotFoundException();
    return card;
  }

  @Post('lists/:listId/cards')
  async create(@CurrentUser() actor: AuthenticatedUser, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('listId', ParseUUIDPipe) listId: string, @Body() body: Record<string, unknown> | undefined) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { listId });
      const createdBy = actor.id;
      const list = await tx.list.findFirst({ where: { id: listId, isArchived: false, board: { workspaceId } }, select: { id: true } });
      if (!list) throw new NotFoundException();
      const last = await tx.card.aggregate({ where: { listId }, _max: { position: true } });
      return tx.card.create({
        data: {
          listId, createdBy, position: (last._max.position?.toNumber() ?? 0) + 1, title: taskText(body?.title, 'title'),
          description: optionalText(body?.description, 'description'),
          dueDate: optionalDate(body?.dueDate, 'dueDate'),
        },
      });
    });
  }

  @Patch('cards/:cardId')
  async update(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown> | undefined) {
    return this.prisma.$transaction(async (tx) => {
      const boardId = await lockTaskBoard(tx, workspaceId, { cardId: id });
      const listId = body?.listId;
      if (listId !== undefined) {
        if (typeof listId !== 'string' || !isUUID(listId)) throw new BadRequestException('Invalid listId');
        const dest = await tx.list.findFirst({ where: { id: listId, boardId, isArchived: false } });
        if (!dest) throw new NotFoundException();
      }
      const [card] = await tx.card.updateManyAndReturn({
        where: { id, list: { board: { workspaceId } } },
        data: {
          listId,
          title: body?.title === undefined ? undefined : taskText(body.title, 'title'),
          description: optionalText(body?.description, 'description'),
          dueDate: optionalDate(body?.dueDate, 'dueDate'),
          completedAt: optionalDate(body?.completedAt, 'completedAt'),
          isArchived: body?.isArchived === undefined ? undefined : taskFlag(body.isArchived, 'isArchived'),
        },
      });
      if (!card) throw new NotFoundException();
      return card;
    });
  }

  @Post('cards/:cardId/move/:listId')
  @HttpCode(200)
  async move(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string, @Param('listId', ParseUUIDPipe) listId: string, @Body() body: Record<string, unknown> | undefined) {
    return this.prisma.$transaction(async (tx) => {
      const boardId = await lockTaskBoard(tx, workspaceId, { cardId: id });
      const destination = await tx.list.findFirst({
        where: { id: listId, boardId, isArchived: false },
      });
      if (!destination) throw new NotFoundException();
      if (body?.order === undefined) {
        return tx.card.update({ where: { id }, data: { listId, position: taskPosition(body?.position) } });
      }
      const others = await tx.card.findMany({
        where: { listId, id: { not: id }, isArchived: false },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: { id: true, position: true },
      });
      let index = others.length;
      const order = body.order;
      if (order !== null) {
        if (typeof order !== 'object' || !('cardId' in order) || !('after' in order)
          || typeof order.cardId !== 'string' || typeof order.after !== 'boolean') {
          throw new BadRequestException('Invalid drop target');
        }
        index = others.findIndex((card) => card.id === order.cardId);
        if (index < 0) throw new ConflictException('Drop target has changed');
        if (order.after) index++;
      }
      for (const [i, card] of others.entries()) {
        const position = i < index ? i + 1 : i + 2;
        if (!card.position.equals(position)) {
          await tx.card.update({ where: { id: card.id }, data: { position } });
        }
      }
      return tx.card.update({ where: { id }, data: { listId, position: index + 1 } });
    });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Delete('cards/:cardId')
  @HttpCode(204)
  async remove(@Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId: id });
      const result = await tx.card.deleteMany({ where: { id, list: { board: { workspaceId } }, attachments: { none: {} } } });
      if (result.count) return;
      const card = await tx.card.findFirst({ where: { id, list: { board: { workspaceId } } }, select: { id: true } });
      if (card) throw new ConflictException('Remove attachments before deleting the card');
      throw new NotFoundException();
    });
  }
}
