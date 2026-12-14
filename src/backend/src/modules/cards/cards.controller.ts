import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TaskAccessService } from '../task-access/task-access.service.js';
import type { TaskRequest } from '../task-access/task-access.service.js';
import { optionalDate, optionalText, taskFlag, taskPage, taskPosition, taskText } from '../task-access/task-input.js';

@Controller('api/v1/workspaces/:workspaceId')
export class CardsController {
  constructor(private readonly prisma: PrismaService, private readonly access: TaskAccessService) {}

  @Get('cards')
  async list(
    @Req() request: TaskRequest,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Query('boardId', new ParseUUIDPipe({ optional: true })) boardId?: string,
    @Query('page') rawPage?: string,
    @Query('pageSize') rawPageSize?: string,
  ) {
    await this.access.require(request, workspaceId);
    if (boardId && !await this.prisma.board.findFirst({ where: { id: boardId, workspaceId } })) {
      throw new NotFoundException();
    }
    const page = taskPage(rawPage, 1, 1000000);
    const pageSize = taskPage(rawPageSize, 20, 100);
    const where = { list: { board: { workspaceId, id: boardId } } };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.card.findMany({ where, orderBy: [{ position: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.card.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  @Get('cards/:cardId')
  async get(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string) {
    await this.access.require(request, workspaceId);
    const card = await this.prisma.card.findFirst({ where: { id, list: { board: { workspaceId } } }, include: { comments: { orderBy: { createdAt: 'asc' } } } });
    if (!card) throw new NotFoundException();
    return card;
  }

  @Post('lists/:listId/cards')
  async create(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('listId', ParseUUIDPipe) listId: string, @Body() body: Record<string, unknown> | undefined) {
    const createdBy = await this.access.require(request, workspaceId);
    const list = await this.prisma.list.findFirst({ where: { id: listId, board: { workspaceId } }, select: { id: true } });
    if (!list) throw new NotFoundException();
    return this.prisma.card.create({
      data: {
        listId, createdBy, title: taskText(body?.title, 'title'),
        description: optionalText(body?.description, 'description'),
        dueDate: optionalDate(body?.dueDate, 'dueDate'),
      },
    });
  }

  @Patch('cards/:cardId')
  async update(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown> | undefined) {
    await this.access.require(request, workspaceId);
    const [card] = await this.prisma.card.updateManyAndReturn({
      where: { id, list: { board: { workspaceId } } },
      data: {
        title: body?.title === undefined ? undefined : taskText(body.title, 'title'),
        description: optionalText(body?.description, 'description'),
        dueDate: optionalDate(body?.dueDate, 'dueDate'),
        completedAt: optionalDate(body?.completedAt, 'completedAt'),
        isArchived: body?.isArchived === undefined ? undefined : taskFlag(body.isArchived, 'isArchived'),
      },
    });
    if (!card) throw new NotFoundException();
    return card;
  }

  @Post('cards/:cardId/move/:listId')
  @HttpCode(200)
  async move(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string, @Param('listId', ParseUUIDPipe) listId: string, @Body() body: Record<string, unknown> | undefined) {
    await this.access.require(request, workspaceId);
    const position = taskPosition(body?.position);
    return this.prisma.$transaction(async (tx) => {
      const destination = await tx.list.findFirst({
        where: { id: listId, isArchived: false, board: { workspaceId, isArchived: false } },
        select: { boardId: true },
      });
      if (!destination) throw new NotFoundException();
      const [card] = await tx.card.updateManyAndReturn({
        where: { id, list: { boardId: destination.boardId, board: { workspaceId } } },
        data: { listId, position },
      });
      if (!card) throw new NotFoundException();
      return card;
    });
  }

  @Delete('cards/:cardId')
  @HttpCode(204)
  async remove(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) id: string) {
    await this.access.require(request, workspaceId, true);
    const result = await this.prisma.card.deleteMany({ where: { id, list: { board: { workspaceId } }, attachments: { none: {} } } });
    if (result.count) return;
    const card = await this.prisma.card.findFirst({ where: { id, list: { board: { workspaceId } } }, select: { id: true } });
    if (card) throw new ConflictException('Remove attachments before deleting the card');
    throw new NotFoundException();
  }
}
