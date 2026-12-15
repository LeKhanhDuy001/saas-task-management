import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { EntitlementPort } from '../../billing/entitlement.port.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { TaskQuotaService } from './task-quota.service.js';

function mockTx(boardCount: number, usedBytes: bigint) {
  return {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'ws-1' }]),
    board: { count: vi.fn().mockResolvedValue(boardCount) },
    attachment: { aggregate: vi.fn().mockResolvedValue({ _sum: { fileSize: usedBytes } }) },
  } as unknown as Prisma.TransactionClient;
}

describe('TaskQuotaService', () => {
  const entitlement: EntitlementPort = {
    getTaskLimits: vi.fn().mockResolvedValue({ maxBoards: 2, maxStorageMb: 1 }),
    getMemberLimit: vi.fn().mockResolvedValue(3),
  };

  it('allows board creation below limit and rejects at/above limit', async () => {
    const service = new TaskQuotaService(entitlement);
    await expect(service.board(mockTx(1, 0n), '00000000-0000-4000-8000-000000000001')).resolves.toBeUndefined();
    await expect(service.board(mockTx(2, 0n), '00000000-0000-4000-8000-000000000001')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('allows storage up to exact MB limit and rejects 1 byte over', async () => {
    const service = new TaskQuotaService(entitlement);
    const oneMb = 1048576;
    await expect(
      service.storage(mockTx(0, BigInt(oneMb - 100)), '00000000-0000-4000-8000-000000000001', 100),
    ).resolves.toBeUndefined();
    await expect(
      service.storage(mockTx(0, BigInt(oneMb - 100)), '00000000-0000-4000-8000-000000000001', 101),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
