import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../common/workspace-role.guard.js';
import { WORKSPACE_ROLES_KEY } from '../common/workspace-roles.decorator.js';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';

describe('InvoicesController', () => {
  let controller: InvoicesController;
  let moduleRef: TestingModule | undefined;
  const service = { list: vi.fn() };
  const user = { id: 'user-1', email: 'user@example.test', isVerified: true };
  const response = { items: [], page: 1, limit: 20, total: 0, totalPages: 0 };
  const guard = { canActivate: () => true };

  beforeEach(async () => {
    vi.resetAllMocks();
    service.list.mockResolvedValue(response);
    moduleRef = await Test.createTestingModule({
      controllers: [InvoicesController],
      providers: [{ provide: InvoicesService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard).useValue(guard)
      .overrideGuard(WorkspaceMemberGuard).useValue(guard)
      .overrideGuard(WorkspaceRoleGuard).useValue(guard)
      .compile();
    controller = moduleRef.get(InvoicesController);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should pass the authenticated user and query to the service', async () => {
    expect(await controller.list('workspace-1', user, { page: 1, limit: 20 })).toEqual(response);
    expect(service.list).toHaveBeenCalledWith('workspace-1', 'user-1', 1, 20);
  });

  it('should declare the OWNER role requirement', () => {
    expect(new Reflector().get(WORKSPACE_ROLES_KEY, InvoicesController)).toEqual(['OWNER']);
  });
});
