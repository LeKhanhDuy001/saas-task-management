import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { PlansController } from './plans.controller.js';
import { PlansService } from './plans.service.js';

describe('PlansController', () => {
  let controller: PlansController;

  const serviceMock = {
    findAll: vi.fn<PlansService['findAll']>(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [PlansController],

        providers: [
          {
            provide: PlansService,
            useValue: serviceMock,
          },
        ],
      }).compile();

    controller = module.get<PlansController>(PlansController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return plans', async () => {
    serviceMock.findAll.mockResolvedValue({items: [],});

    expect(await controller.findAll()).toEqual({items: [],});

    expect(serviceMock.findAll).toHaveBeenCalledOnce();
  });
});
