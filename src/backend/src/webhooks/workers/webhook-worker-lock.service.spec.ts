import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebhookWorkerLockService } from './webhook-worker-lock.service.js';

const { clientMock, clientConstructor } = vi.hoisted(() => {
  const clientMock = {
    connect: vi.fn(),
    query: vi.fn(),
    end: vi.fn(),
    on: vi.fn(),
  };
  const clientConstructor = vi.fn(function () {
    return clientMock;
  });
  return { clientMock, clientConstructor };
});

vi.mock('pg', () => ({ Client: clientConstructor }));

describe('WebhookWorkerLockService', () => {
  let service: WebhookWorkerLockService;
  const execute = vi.fn<() => Promise<void>>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('DIRECT_URL', 'postgresql://example.invalid/taskflow');
    clientMock.connect.mockResolvedValue(undefined);
    clientMock.query.mockResolvedValue({ rows: [{ acquired: true }] });
    clientMock.end.mockResolvedValue(undefined);
    execute.mockResolvedValue(undefined);
    service = new WebhookWorkerLockService();
  });

  afterEach(() => { vi.unstubAllEnvs(); });

  it('should hold a dedicated connection until processing completes', async () => {
    execute.mockImplementationOnce(() => {
      expect(clientMock.end).not.toHaveBeenCalled();
      return Promise.resolve();
    });
    expect(await service.runExclusive(execute)).toBe(true);
    expect(clientMock.query).toHaveBeenCalledWith(
      'SELECT pg_try_advisory_lock($1::integer, $2::integer) AS acquired',
      [20261215, 1207],
    );
    expect(execute).toHaveBeenCalledTimes(1);
    expect(clientMock.end).toHaveBeenCalledTimes(1);
  });

  it('should skip processing when another worker holds the lock', async () => {
    clientMock.query.mockResolvedValueOnce({ rows: [{ acquired: false }] });
    expect(await service.runExclusive(execute)).toBe(false);
    expect(execute).not.toHaveBeenCalled();
    expect(clientMock.end).toHaveBeenCalledTimes(1);
  });

  it('should close the connection when processing fails', async () => {
    execute.mockRejectedValueOnce(new Error('Worker failed'));
    await expect(service.runExclusive(execute)).rejects.toThrow('Worker failed');
    expect(clientMock.end).toHaveBeenCalledTimes(1);
  });

  it('should not process events if lock acquisition fails', async () => {
    clientMock.query.mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(service.runExclusive(execute)).rejects.toThrow('Database unavailable');
    expect(execute).not.toHaveBeenCalled();
    expect(clientMock.end).toHaveBeenCalledTimes(1);
  });

  it('should not process events if connection fails', async () => {
    clientMock.connect.mockRejectedValueOnce(new Error('Connection failed'));
    await expect(service.runExclusive(execute)).rejects.toThrow('Connection failed');
    expect(execute).not.toHaveBeenCalled();
    expect(clientMock.end).toHaveBeenCalledTimes(1);
  });

  it('should require a direct database URL', async () => {
    vi.stubEnv('DIRECT_URL', '');
    await expect(service.runExclusive(execute)).rejects.toThrow('DIRECT_URL is required');
    expect(clientConstructor).not.toHaveBeenCalled();
  });
});
