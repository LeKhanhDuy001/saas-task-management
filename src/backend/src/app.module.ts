import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { HealthController } from './health/health.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { WorkspacesModule } from './workspaces/workspaces.module.js';

import { TaskManagementModule } from './modules/task-management.module.js';

@Module({
  imports: [PrismaModule, AuthModule, UsersModule, WorkspacesModule, TaskManagementModule],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
