import { AttachmentsController, FileTickets, LocalTransferController } from './attachments/attachments.controller.js';
import { FILE_STORAGE } from './attachments/file-storage.port.js';
import { createFileStorage } from './attachments/file-storage.factory.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ENTITLEMENT_PORT } from '../billing/entitlement.port.js';
import { PrismaEntitlementAdapter } from '../billing/prisma-entitlement.adapter.js';
import { TaskQuotaService } from './task-access/task-quota.service.js';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { BoardsController } from './boards/boards.controller.js';
import { CardsController } from './cards/cards.controller.js';
import { CommentsController } from './comments/comments.controller.js';
import { ListsController } from './lists/lists.controller.js';
import { AuthModule } from '../auth/auth.module.js';
import { CardCollaborationController } from './cards/card-collaboration.controller.js';

@Module({
  providers: [FileTickets, { provide: FILE_STORAGE, useFactory: createFileStorage, inject: [PrismaService] }, TaskQuotaService, { provide: ENTITLEMENT_PORT, useClass: PrismaEntitlementAdapter }],
  imports: [PrismaModule, AuthModule],
  controllers: [
    AttachmentsController, LocalTransferController, BoardsController, ListsController, CardsController, CommentsController, CardCollaborationController,
  ],
})
export class TaskManagementModule {}
