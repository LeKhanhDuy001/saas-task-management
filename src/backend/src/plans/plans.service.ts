
import { Inject, Injectable } from '@nestjs/common';
import { PLAN_REPOSITORY, } from './repositories/plan-repository.interface.js';
import type { IPlanRepository, } from './repositories/plan-repository.interface.js';
import type { PlansResponseDto, } from './dto/plan-response.dto.js';

@Injectable()
export class PlansService {
  constructor(
    @Inject(PLAN_REPOSITORY)
    private readonly planRepository: IPlanRepository,
  ) {}

  async findAll(): Promise<PlansResponseDto> {
    // BR43: Gói dịch vụ có tên, giá, chu kỳ thanh toán, giới hạn tài nguyên và trạng thái hoạt động.
    // Chính sách hiển thị: chỉ cung cấp các gói đang hoạt động cho người dùng lựa chọn.
    const plans =
      await this.planRepository.findActivePlans();

    // Mapping dữ liệu sang response DTO theo API Contract.
    return {
      items: plans.map((plan) => ({
        id: plan.id,
        name: plan.name,
        price: plan.price,
        currency: 'USD',
        maxMembers: plan.maxMembers,
        maxBoards: plan.maxBoards,
      })),
    };
  }
}
