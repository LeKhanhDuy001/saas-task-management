import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PlansController } from './plans.controller.js';
import { PlansService } from './plans.service.js';
import { PLAN_REPOSITORY, } from './repositories/plan-repository.interface.js';
import { PlanRepository, } from './repositories/plan.repository.js';

@Module({
  imports: [
    PrismaModule,
  ],

  controllers: [
    PlansController,
  ],

  providers: [
    PlansService,
    {
      provide: PLAN_REPOSITORY,
      useClass: PlanRepository,
    },
  ],

  exports: [
    PlansService,
  ],
})
export class PlansModule {}
