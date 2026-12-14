import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TaskAccessService } from '../task-access/task-access.service.js';
import type { TaskRequest } from '../task-access/task-access.service.js';
import { taskFlag, taskPosition, taskText } from '../task-access/task-input.js';

@Controller('api/v1/workspaces/:workspaceId/boards/:boardId/lists')
export class ListsController {
  constructor(private readonly prisma: PrismaService, private readonly access: TaskAccessService) {}

  private async requireBoard(id: string, workspaceId: string) {
    const board = await this.prisma.board.findFirst({ where: { id, workspaceId }, select: { id: true } });
    if (!board) throw new NotFoundException();
  }

  @Get()
  async list(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string) {
    await this.access.require(request, workspaceId);
    await this.requireBoard(boardId, workspaceId);
    return this.prisma.list.findMany({ where: { boardId, board: { workspaceId } }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
  }

  @Post()
  async create(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string, @Body() body: Record<string, unknown> | undefined) {
    await this.access.require(request, workspaceId, true);
    await this.requireBoard(boardId, workspaceId);
    return this.prisma.list.create({ data: { boardId, name: taskText(body?.name, 'name'), position: taskPosition(body?.position) } });
  }

  @Patch(':listId')
  async update(@Req() request: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('boardId', ParseUUIDPipe) boardId: string, @Param('listId', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown> | undefined) {
    await this.access.require(request, workspaceId, true);
    const [list] = await this.prisma.list.updateManyAndReturn({
      where: { id, boardId, board: { workspaceId } },
      data: {
        name: body?.name === undefined ? undefined : taskText(body.name, 'name'),
        position: body?.position === undefined ? undefined : taskPosition(body.position),
        isArchived: body?.isArchived === undefined ? undefined : taskFlag(body.isArchived, 'isArchived'),
      },
    });
    if (!list) throw new NotFoundException();
    return list;
  }
}
