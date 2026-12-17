import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PlanRepository } from './plan.repository.js';

describe('PlanRepository', () => {
  let repository: PlanRepository;

  const prismaMock = {
    plan: {
      findMany: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          PlanRepository,
          {
            provide: PrismaService,
            useValue: prismaMock,
          },
        ],
      }).compile();

    repository = module.get<PlanRepository>(PlanRepository);
  });

  it('should query only active plans', async () => {
    prismaMock.plan.findMany.mockResolvedValue([]);

    expect(await repository.findActivePlans(),).toEqual([]);

    expect(
      prismaMock.plan.findMany,
    ).toHaveBeenCalledWith({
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
  });

  it('should map Decimal price to number', async () => {
    prismaMock.plan.findMany.mockResolvedValue([
      {
        id: 'pro-plan-id',
        name: 'Pro',
        price: {toNumber: () => 9.99,},
        maxMembers: 30,
        maxBoards: 50,
      },
    ]);

    expect(
      await repository.findActivePlans(),
    ).toEqual([
      {
        id: 'pro-plan-id',
        name: 'Pro',
        price: 9.99,
        maxMembers: 30,
        maxBoards: 50,
      },
    ]);
  });
});
