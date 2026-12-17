import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WORKSPACE_ROLES_KEY } from '../common/workspace-roles.decorator.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

describe('PaymentsController', () => {
  let controller: PaymentsController;
  let moduleRef: TestingModule | undefined;
  const service = { list: vi.fn(), synchronize: vi.fn() };
  const user = { id: 'user-1', email: 'user@example.test', isVerified: true };
  const response = { items: [] };
  const guard = { canActivate: () => true };

  beforeEach(async () => {
    vi.resetAllMocks();
    service.list.mockResolvedValue(response);
    service.synchronize.mockResolvedValue(response);
    moduleRef = await Test.createTestingModule({ controllers: [PaymentsController], providers: [{ provide: PaymentsService, useValue: service }] })
      .overrideGuard(JwtAuthGuard).useValue(guard)
      .overrideGuard(WorkspaceMemberGuard).useValue(guard)
      .overrideGuard(WorkspaceRoleGuard).useValue(guard)
      .compile();
    controller = moduleRef.get(PaymentsController);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should delegate listing using the authenticated user', async () => {
    expect(await controller.list('workspace-1', 'invoice-1', user)).toEqual(response);
    expect(service.list).toHaveBeenCalledWith('workspace-1', 'user-1', 'invoice-1');
  });

  it('should delegate synchronization without accepting an amount from the client', async () => {
    expect(await controller.synchronize('workspace-1', 'invoice-1', user)).toEqual(response);
    expect(service.synchronize).toHaveBeenCalledWith('workspace-1', 'user-1', 'invoice-1');
  });

  it('should declare the OWNER role requirement', () => {
    expect(new Reflector().get(WORKSPACE_ROLES_KEY, PaymentsController)).toEqual(['OWNER']);
  });
});
