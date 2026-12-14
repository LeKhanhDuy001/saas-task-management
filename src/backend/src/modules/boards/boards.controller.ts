import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TaskAccessService } from '../task-access/task-access.service.js';
import type { TaskRequest } from '../task-access/task-access.service.js';
import { optionalText, taskFlag, taskPage, taskText } from '../task-access/task-input.js';

@Controller('api/v1/workspaces/:workspaceId/boards')
export class BoardsController {
  constructor(private readonly prisma: PrismaService, private readonly access: TaskAccessService) {}

  @Get()
  async list(
    @Req() request: TaskRequest,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Query('page') rawPage?: string,
    @Query('pageSize') rawPageSize?: string,
  ) {
    await this.access.require(request, workspaceId);
    const page = taskPage(rawPage, 1, 1000000);
    const pageSize = taskPage(rawPageSize, 20, 100);
    const where = { workspaceId };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.board.findMany({ where, orderBy: [{ position: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.board.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  @Post()
  async create(
    @Req() request: TaskRequest,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Body() body: Record<string, unknown> | undefined,
  ) {
    const createdBy = await this.access.require(request, workspaceId, true);
    return this.prisma.board.create({
      data: { workspaceId, createdBy, name: taskText(body?.name, 'name'), description: optionalText(body?.description, 'description') },
    });
  }

  @Patch(':boardId')
  async update(
    @Req() request: TaskRequest,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('boardId', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown> | undefined,
  ) {
    await this.access.require(request, workspaceId, true);
    const [board] = await this.prisma.board.updateManyAndReturn({
      where: { id, workspaceId },
      data: {
        name: body?.name === undefined ? undefined : taskText(body.name, 'name'),
        description: optionalText(body?.description, 'description'),
        background: body?.background === null ? null : body?.background === undefined ? undefined : taskText(body.background, 'background'),
        isArchived: body?.isArchived === undefined ? undefined : taskFlag(body.isArchived, 'isArchived'),
      },
    });
    if (!board) throw new NotFoundException();
    return board;
  }
}
