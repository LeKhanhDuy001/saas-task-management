import {
  Inject,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { SUBSCRIPTION_REPOSITORY, } from './repositories/subscription-repository.interface.js';
import type { ISubscriptionRepository, } from './repositories/subscription-repository.interface.js';
import type { SubscriptionResponseDto, } from './dto/subscription-response.dto.js';

@Injectable()
export class SubscriptionsService {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY)
    private readonly subscriptionRepository: ISubscriptionRepository,
  ) {}

  async findCurrent(workspaceId: string, userId: string | undefined,): Promise<SubscriptionResponseDto> {
    // BR-TODO: Người dùng phải được xác thực trước khi truy cập Subscription.
    if (!userId) {
      throw new UnauthorizedException('Người dùng chưa đăng nhập',);
    }

    // BR-TODO: Người dùng chỉ được truy cập dữ liệu Workspace mà mình là thành viên.
    const role =
      await this.subscriptionRepository.findMembershipRole(
        workspaceId,
        userId,
      );

    // BR-TODO: Owner, Admin và Member của Workspace được phép xem Subscription.
    const allowedRoles = [
      'OWNER',
      'ADMIN',
      'MEMBER',
    ];

    if (!role || !allowedRoles.includes(role.toUpperCase())) {
      throw new ForbiddenException(
        'Bạn không có quyền truy cập Workspace này',
      );
    }

    // Quy ước đọc tạm thời: lấy Subscription được tạo gần nhất của Workspace.
    const subscription = await this.subscriptionRepository.findLatestByWorkspaceId(workspaceId)
    if (!subscription) {
      throw new NotFoundException('Không tìm thấy Subscription của Workspace',);
    }

    return {
      workspaceId: subscription.workspaceId,
      planId: subscription.planId,
      status: subscription.status,
    };
  }
}
