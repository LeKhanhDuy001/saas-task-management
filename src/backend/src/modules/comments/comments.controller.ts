import { Body, Controller, Delete, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TaskAccessService } from '../task-access/task-access.service.js';
import type { TaskRequest } from '../task-access/task-access.service.js';
import { taskText } from '../task-access/task-input.js';

@Controller('api/v1/workspaces/:workspaceId/cards/:cardId/comments')
export class CommentsController {
  constructor(private readonly prisma: PrismaService, private readonly access: TaskAccessService) {}

  @Post()
  async create(@Req() req: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Body('content') content: unknown) {
    const userId = await this.access.require(req, workspaceId);
    const card = await this.prisma.card.findFirst({ where: { id: cardId, list: { board: { workspaceId } } }, select: { id: true } });
    if (!card) throw new NotFoundException();
    return this.prisma.comment.create({ data: { cardId, userId, content: taskText(content, 'content', 10000) } });
  }

  @Patch(':commentId')
  async update(@Req() req: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Param('commentId', ParseUUIDPipe) id: string, @Body('content') content: unknown) {
    const userId = await this.access.require(req, workspaceId);
    const [comment] = await this.prisma.comment.updateManyAndReturn({
      where: { id, cardId, userId, card: { list: { board: { workspaceId } } } },
      data: { content: taskText(content, 'content', 10000) },
    });
    if (!comment) throw new NotFoundException();
    return comment;
  }

  @Delete(':commentId')
  @HttpCode(204)
  async remove(@Req() req: TaskRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Param('commentId', ParseUUIDPipe) id: string) {
    const userId = await this.access.require(req, workspaceId);
    const { count } = await this.prisma.comment.deleteMany({
      where: { id, cardId, userId, card: { list: { board: { workspaceId } } } },
    });
    if (!count) throw new NotFoundException();
  }
}
