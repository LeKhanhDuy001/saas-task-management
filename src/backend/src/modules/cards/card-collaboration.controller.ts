import {
  Body, Controller, Delete, HttpCode, NotFoundException, Param, ParseUUIDPipe,
  Patch, Post, Put, UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../../common/workspace-roles.decorator.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { taskFlag, taskText } from '../task-access/task-input.js';

@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER', 'ADMIN', 'MEMBER')
@Controller('api/v1/workspaces/:workspaceId/cards/:cardId')
export class CardCollaborationController {
  constructor(private readonly prisma: PrismaService) {}

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Put('members/:userId')
  async assign(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const member = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
      });
      if (!member) throw new NotFoundException();
      return tx.cardMember.upsert({
        where: { cardId_userId: { cardId, userId } }, create: { cardId, userId }, update: {},
      });
    });
  }

  @WorkspaceRoles('OWNER', 'ADMIN')
  @Delete('members/:userId')
  @HttpCode(204)
  async unassign(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      await tx.cardMember.deleteMany({ where: { cardId, userId } });
    });
  }

  @Post('labels')
  async label(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Body('name') rawName: unknown,
    @Body('color') rawColor: unknown,
  ) {
    const name = taskText(rawName, 'name', 100);
    const color = taskText(rawColor ?? '#5264ae', 'color', 30);
    return this.prisma.$transaction(async (tx) => {
      const boardId = await lockTaskBoard(tx, workspaceId, { cardId });
      const label = await tx.label.upsert({
        where: { boardId_name: { boardId, name } }, create: { boardId, name, color }, update: {},
      });
      return tx.cardLabel.upsert({
        where: { cardId_labelId: { cardId, labelId: label.id } },
        create: { cardId, labelId: label.id }, update: {},
      });
    });
  }

  @Delete('labels/:labelId')
  @HttpCode(204)
  async unlabel(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('labelId', ParseUUIDPipe) labelId: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const boardId = await lockTaskBoard(tx, workspaceId, { cardId });
      await tx.cardLabel.deleteMany({ where: { cardId, labelId, label: { boardId } } });
    });
  }

  @Post('checklists')
  async addChecklist(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Body('title') value: unknown,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      return tx.checklist.create({ data: { cardId, title: taskText(value, 'title') } });
    });
  }

  @Post('checklists/:checklistId/items')
  async addItem(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('checklistId', ParseUUIDPipe) checklistId: string,
    @Body('content') value: unknown,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const checklist = await tx.checklist.findFirst({ where: { id: checklistId, cardId } });
      if (!checklist) throw new NotFoundException();
      return tx.checklistItem.create({ data: { checklistId, content: taskText(value, 'content', 1000) } });
    });
  }

  @Patch('checklist-items/:id')
  async checkItem(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isChecked') checked: unknown,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const [item] = await tx.checklistItem.updateManyAndReturn({
        where: { id, checklist: { cardId } }, data: { isChecked: taskFlag(checked, 'isChecked') },
      });
      if (!item) throw new NotFoundException();
      return item;
    });
  }

  @Delete('checklist-items/:id')
  @HttpCode(204)
  async deleteItem(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const result = await tx.checklistItem.deleteMany({ where: { id, checklist: { cardId } } });
      if (!result.count) throw new NotFoundException();
    });
  }
}
