import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { Body, Controller, Delete, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { taskText } from '../task-access/task-input.js';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../../common/workspace-roles.decorator.js';
import { CurrentUser } from '../../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/authenticated-user.js';

@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER', 'ADMIN', 'MEMBER')
@Controller('api/v1/workspaces/:workspaceId/cards/:cardId/comments')
export class CommentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  async create(@CurrentUser() actor: AuthenticatedUser, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Body('content') content: unknown) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const userId = actor.id;
      const card = await tx.card.findFirst({ where: { id: cardId, list: { board: { workspaceId } } }, select: { id: true } });
      if (!card) throw new NotFoundException();
      return tx.comment.create({ data: { cardId, userId, content: taskText(content, 'content', 10000) } });
    });
  }

  @Patch(':commentId')
  async update(@CurrentUser() actor: AuthenticatedUser, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Param('commentId', ParseUUIDPipe) id: string, @Body('content') content: unknown) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const userId = actor.id;
      const [comment] = await tx.comment.updateManyAndReturn({
        where: { id, cardId, userId, card: { list: { board: { workspaceId } } } },
        data: { content: taskText(content, 'content', 10000) },
      });
      if (!comment) throw new NotFoundException();
      return comment;
    });
  }

  @Delete(':commentId')
  @HttpCode(204)
  async remove(@CurrentUser() actor: AuthenticatedUser, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Param('commentId', ParseUUIDPipe) id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const userId = actor.id;
      const { count } = await tx.comment.deleteMany({
        where: { id, cardId, userId, card: { list: { board: { workspaceId } } } },
      });
      if (!count) throw new NotFoundException();
    });
  }
}
