import { Controller, Get } from '@nestjs/common';
import { PlansService } from './plans.service.js';
import type { PlansResponseDto, } from './dto/plan-response.dto.js';

@Controller('api/v1/plans')
export class PlansController {
  constructor(
    private readonly plansService: PlansService,
  ) {}

  @Get()
  findAll(): Promise<PlansResponseDto> {
    return this.plansService.findAll();
  }
}
