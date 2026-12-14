import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import type { AuthenticatedUser } from '../common/authenticated-user.js';
import type { CreateCheckoutSessionDto, } from './dto/create-checkout-session.dto.js';

describe('BillingController', () => {
  let controller: BillingController;
  let moduleRef: TestingModule | undefined;

  // ==========================================
  // MOCK BILLING SERVICE
  // ==========================================

  const billingServiceMock = {
    createCheckoutSession:
      vi.fn<BillingService['createCheckoutSession']>(),
  };

  // ==========================================
  // MOCK GUARDS
  // ==========================================

  const guardMock = {canActivate: vi.fn().mockReturnValue(true),};

  // ==========================================
  // TEST DATA
  // ==========================================

  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const user: AuthenticatedUser = {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'owner@example.com',
    isVerified: true,
  };

  const dto: CreateCheckoutSessionDto = {planId,};

  // ==========================================
  // SETUP TESTING MODULE
  // ==========================================

  beforeEach(async () => {
    vi.resetAllMocks();
    guardMock.canActivate.mockReturnValue(true);
    moduleRef = undefined;
    moduleRef = await Test.createTestingModule({
      controllers: [
        BillingController,
      ],
      providers: [
        {
          provide: BillingService,
          useValue: billingServiceMock,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(guardMock)

      .overrideGuard(WorkspaceMemberGuard)
      .useValue(guardMock)

      .overrideGuard(WorkspaceRoleGuard)
      .useValue(guardMock)

      .compile();

    controller = moduleRef.get<BillingController>(BillingController,);
  });

  // ==========================================
  // CLEANUP
  // ==========================================

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // ==========================================
  // TEST 1: KHỞI TẠO CONTROLLER
  // ==========================================

  it('should be defined', () => {expect(controller).toBeDefined();});

  // ==========================================
  // TEST 2: KIỂM TRA THAM SỐ
  // ==========================================

  it('should call billing service with correct arguments', async () => {
    billingServiceMock.createCheckoutSession
      .mockResolvedValue({
        checkoutUrl:
          'https://checkout.stripe.com/test',
      });
    await controller.createCheckoutSession(
      workspaceId,
      dto,
      user,
    );

    expect(
      billingServiceMock.createCheckoutSession,
    ).toHaveBeenCalledWith(
      workspaceId,
      planId,
      user.id,
    );

    expect(billingServiceMock.createCheckoutSession,).toHaveBeenCalledTimes(1);
  });

  // ==========================================
  // TEST 3: KIỂM TRA RESPONSE
  // ==========================================

  it('should return checkout session response', async () => {
    const mockResponse = {
      checkoutUrl:
        'https://checkout.stripe.com/test',
    };

    billingServiceMock.createCheckoutSession.mockResolvedValue(mockResponse);

    const result =
      await controller.createCheckoutSession(
        workspaceId,
        dto,
        user,
      );
    expect(result).toEqual(mockResponse);
  });

  // ==========================================
  // TEST 4: KIỂM TRA EXCEPTION
  // ==========================================

  it('should propagate billing service errors', async () => {
    billingServiceMock.createCheckoutSession
      .mockRejectedValue(
        new ForbiddenException('Only workspace owner can upgrade plan',),
      );

    await expect(
      controller.createCheckoutSession(
        workspaceId,
        dto,
        user,
      ),
    ).rejects.toThrow('Only workspace owner can upgrade plan',);
  });
});