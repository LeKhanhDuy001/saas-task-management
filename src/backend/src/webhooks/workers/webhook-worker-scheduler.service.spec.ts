import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebhookWorkerService } from './webhook-worker.service.js';
import { WebhookWorkerLockService } from './webhook-worker-lock.service.js';
import { WebhookWorkerSchedulerService } from './webhook-worker-scheduler.service.js';

describe('WebhookWorkerSchedulerService', () => {
  let scheduler: WebhookWorkerSchedulerService;
  let moduleRef: TestingModule | undefined;
  const worker = { runOnce: vi.fn<(limit: number) => Promise<unknown>>() };
  const lock = { runExclusive: vi.fn<(run: () => Promise<unknown>) => Promise<boolean>>() };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.stubEnv('WEBHOOK_WORKER_ENABLED', 'true');
    vi.stubEnv('WEBHOOK_WORKER_POLL_MS', '1000');
    vi.stubEnv('WEBHOOK_WORKER_BATCH_SIZE', '5');
    vi.stubEnv('DIRECT_URL', 'postgresql://example.invalid/taskflow');
    worker.runOnce.mockResolvedValue(null);
    lock.runExclusive.mockImplementation(async (run) => {
      await run();
      return true;
    });
    moduleRef = await Test.createTestingModule({
      providers: [
        WebhookWorkerSchedulerService,
        { provide: WebhookWorkerService, useValue: worker },
        { provide: WebhookWorkerLockService, useValue: lock },
      ],
    }).compile();
    scheduler = moduleRef.get(WebhookWorkerSchedulerService);
  });

  afterEach(async () => {
    await scheduler?.stop();
    await moduleRef?.close();
    moduleRef = undefined;
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('should remain disabled unless explicitly enabled', async () => {
    vi.stubEnv('WEBHOOK_WORKER_ENABLED', 'false');
    scheduler.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(lock.runExclusive).not.toHaveBeenCalled();
  });

  it('should reject invalid poll configuration', () => {
    vi.stubEnv('WEBHOOK_WORKER_POLL_MS', '0');
    expect(() => scheduler.start()).toThrow('Invalid WEBHOOK_WORKER_POLL_MS');
  });

  it('should execute one cycle with the configured batch size', async () => {
    scheduler.start();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(lock.runExclusive).toHaveBeenCalledTimes(1);
    expect(worker.runOnce).toHaveBeenCalledTimes(1);
    expect(worker.runOnce).toHaveBeenCalledWith(5);
  });

  it('should skip a cycle when the distributed lock is unavailable', async () => {
    lock.runExclusive.mockResolvedValueOnce(false);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.runOnce).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.runOnce).toHaveBeenCalledTimes(1);
  });

  it('should continue after a lock or cycle error', async () => {
    lock.runExclusive.mockRejectedValueOnce(new Error('Database unavailable'));
    scheduler.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.runOnce).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.runOnce).toHaveBeenCalledTimes(1);
  });

  it('should wait for the current cycle before scheduling another', async () => {
    let release!: () => void;
    worker.runOnce.mockReturnValueOnce(new Promise<void>((resolve) => { release = resolve; }));
    scheduler.start();
    try {
      await vi.advanceTimersByTimeAsync(4000);
      expect(worker.runOnce).toHaveBeenCalledTimes(1);
    } finally {
      release();
      await vi.advanceTimersByTimeAsync(0);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.runOnce).toHaveBeenCalledTimes(2);
  });

  it('should drain active work and prevent new cycles on shutdown', async () => {
    let release!: () => void;
    worker.runOnce.mockReturnValueOnce(new Promise<void>((resolve) => { release = resolve; }));
    scheduler.start();
    let stopped = false;
    let stopping: Promise<void> | undefined;
    try {
      await vi.advanceTimersByTimeAsync(1000);
      stopping = scheduler.stop().then(() => { stopped = true; });
      await vi.advanceTimersByTimeAsync(5000);
      expect(stopped).toBe(false);
      expect(worker.runOnce).toHaveBeenCalledTimes(1);
    } finally {
      release();
      await stopping;
    }
    expect(stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(worker.runOnce).toHaveBeenCalledTimes(1);
  });
});
