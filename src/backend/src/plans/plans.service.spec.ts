import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { PlansService } from './plans.service.js';
import {PLAN_REPOSITORY,} from './repositories/plan-repository.interface.js';
import type {IPlanRepository,} from './repositories/plan-repository.interface.js';

describe('PlansService', () => {
  let service: PlansService;

  const repositoryMock = {
    findActivePlans:
      vi.fn<IPlanRepository['findActivePlans']>(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          PlansService,
          {
            provide: PLAN_REPOSITORY,
            useValue: repositoryMock,
          },
        ],
      }).compile();

    service = module.get<PlansService>(PlansService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('BR43 - should return available plans', async () => {
    repositoryMock.findActivePlans.mockResolvedValue([
      {
        id: 'free-plan-id',
        name: 'Free',
        price: 0,
        maxMembers: 3,
        maxBoards: 3,
      },
    ]);

    const result = await service.findAll();

    expect(result).toEqual({
      items: [
        {
          id: 'free-plan-id',
          name: 'Free',
          price: 0,
          currency: 'USD',
          maxMembers: 3,
          maxBoards: 3,
        },
      ],
    });

    expect(
      repositoryMock.findActivePlans,
    ).toHaveBeenCalledOnce();
  });

  it('should return an empty list', async () => {
    repositoryMock.findActivePlans.mockResolvedValue([]);

    expect(await service.findAll()).toEqual({items: [],});
  });
});
