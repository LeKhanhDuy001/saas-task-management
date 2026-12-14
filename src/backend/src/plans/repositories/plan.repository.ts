import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../prisma/prisma.service.js';

import type {
  IPlanRepository,
  PlanRecord,
} from './plan-repository.interface.js';

@Injectable()
export class PlanRepository implements IPlanRepository {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async findActivePlans(): Promise<PlanRecord[]> {
    const plans = await this.prisma.plan.findMany({
      where: {
        isActive: true,
      },

      orderBy: {
        price: 'asc',
      },

      select: {
        id: true,
        name: true,
        price: true,
        maxMembers: true,
        maxBoards: true,
      },
    });

    return plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      price: plan.price.toNumber(),
      maxMembers: plan.maxMembers,
      maxBoards: plan.maxBoards,
    }));
  }
}
