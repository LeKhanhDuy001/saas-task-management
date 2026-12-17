import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PortalRepository } from './portal.repository.js';

describe('PortalRepository', () => {
  let repository: PortalRepository;
  let moduleRef: TestingModule | undefined;
  const prisma = { workspace: { findFirst: vi.fn() } };
  beforeEach(async () => {
    vi.resetAllMocks();
    moduleRef = await Test.createTestingModule({
      providers: [PortalRepository, { provide: PrismaService, useValue: prisma }],
    }).compile();
    repository = moduleRef.get(PortalRepository);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should scope the customer lookup to the owned workspace', async () => {
    const row = { id: 'workspace-1', stripeCustomerId: 'cus_test_123' };
    prisma.workspace.findFirst.mockResolvedValue(row);
    expect(await repository.findOwnedWorkspace('workspace-1', 'user-1')).toEqual(row);
    expect(prisma.workspace.findFirst).toHaveBeenCalledWith({
      where: { id: 'workspace-1', ownerId: 'user-1' },
      select: { id: true, stripeCustomerId: true },
    });
  });
  it('should return null for a workspace not owned by the caller', async () => {
    prisma.workspace.findFirst.mockResolvedValue(null);
    expect(await repository.findOwnedWorkspace('workspace-2', 'user-1')).toBeNull();
  });
});
