import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { BoardsController } from './boards/boards.controller.js';
import { CardsController } from './cards/cards.controller.js';
import { CommentsController } from './comments/comments.controller.js';
import { ListsController } from './lists/lists.controller.js';
import { TaskAccessService } from './task-access/task-access.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [BoardsController, ListsController, CardsController, CommentsController],
  providers: [TaskAccessService],
})
export class TaskManagementModule {}
