import {
  DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command,
  PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { attachmentKey } from './file-storage.port.js';
import { S3FileStorage } from './s3-file-storage.js';
import { createFileStorage } from './file-storage.factory.js';

const uuid = () => randomUUID();
const key = () => attachmentKey(uuid(), uuid(), uuid());
const httpError = (code: number) => Object.assign(new Error(String(code)), { $metadata: { httpStatusCode: code } });

function fixture() {
  const objects = new Map<string, Buffer>();
  const existing = new Set<string>();
  const calls: unknown[] = [];
  const send = vi.fn(async (command: unknown) => {
    calls.push(command);
    if (command instanceof PutObjectCommand) {
      const name = command.input.Key!;
      expect(command.input.IfNoneMatch).toBe('*');
      if (objects.has(name)) throw httpError(412);
      objects.set(name, Buffer.from(command.input.Body as Buffer));
      return {};
    }
    if (command instanceof HeadObjectCommand) {
      const value = objects.get(command.input.Key!);
      if (!value) throw httpError(404);
      return { ContentLength: value.length };
    }
    if (command instanceof GetObjectCommand) {
      const value = objects.get(command.input.Key!);
      if (!value) throw httpError(404);
      return { ContentLength: value.length, Body: { transformToByteArray: async () => value } };
    }
    if (command instanceof DeleteObjectCommand) {
      objects.delete(command.input.Key!);
      return {};
    }
    if (command instanceof ListObjectsV2Command) {
      return { Contents: [...objects.keys()].filter(k => k.startsWith('workspaces/')).map(Key => ({
        Key, LastModified: new Date('2020-01-01T00:00:00Z'),
      })) };
    }
    throw new Error('Unexpected command');
  });
  const tx = {
    $queryRaw: vi.fn(async () => [{ locked: true }]),
    attachment: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => existing.has(where.id) ? { id: where.id } : null) },
  };
  const db = { $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)) };
  const client = { send, destroy: vi.fn() } as unknown as S3Client;
  const storage = new S3FileStorage(client, 'taskflow-test-bucket', db as unknown as PrismaService);
  return { storage, objects, send, existing, tx, calls, db, client };
}

describe('S3 adapter', () => {
  it('stages, finalizes and reads objects without overwriting existing bytes', async () => {
    const { storage, objects } = fixture();
    const name = key();
    const bytes = Buffer.from('first');
    expect(await storage.size(name)).toBeUndefined();
    await storage.put(name, bytes);
    await storage.put(name, Buffer.from('other'));
    expect(await storage.size(name)).toBe(bytes.length);
    await expect(storage.read(name)).rejects.toBeInstanceOf(NotFoundException);
    expect(objects.has(name)).toBe(false);
    await storage.finalize(name, bytes.length);
    await storage.finalize(name, bytes.length);
    expect(await storage.read(name)).toEqual(bytes);
    await storage.remove(name);
    expect(objects.size).toBe(0);
  });
  it('rejects wrong size and invalid identity', async () => {
    const { storage, objects } = fixture();
    const name = key();
    await storage.put(name, Buffer.from('abc'));
    await expect(storage.finalize(name, 10)).rejects.toBeInstanceOf(ConflictException);
    expect(objects.has(name)).toBe(false);
    await expect(storage.put('../unsafe', Buffer.from('a'))).rejects.toThrow('Invalid attachment');
  });
  it('does not mistake denied or failed operations for missing objects', async () => {
    const { storage, send } = fixture();
    send.mockRejectedValueOnce(httpError(403));
    await expect(storage.size(key())).rejects.toBeInstanceOf(ServiceUnavailableException);
    send.mockRejectedValueOnce(httpError(500));
    await expect(storage.read(key())).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('cleans only old permanent objects without a database reference', async () => {
    const { storage, objects, existing, tx } = fixture();
    const orphan = key();
    const live = key();
    const busy = key();
    const pending = 'staging/' + key();
    for (const name of [orphan, live, busy, pending, 'workspaces/foreign']) objects.set(name, Buffer.from('a'));
    existing.add(live.split('/').at(-1)!);
    tx.$queryRaw.mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([{ locked: false }]);
    await storage.cleanupOrphans(Date.parse('2025-01-01T00:00:00Z'));
    expect(objects.has(orphan)).toBe(false);
    for (const name of [live, busy, pending, 'workspaces/foreign']) expect(objects.has(name)).toBe(true);
  });
  it('does not delete if DB lookup fails or grace period has not elapsed', async () => {
    const { storage, objects, tx } = fixture();
    const name = key();
    objects.set(name, Buffer.from('a'));
    await storage.cleanupOrphans(Date.parse('2020-01-01T01:00:00Z'));
    expect(objects.has(name)).toBe(true);
    tx.attachment.findUnique.mockRejectedValueOnce(new Error('DB down'));
    await expect(storage.cleanupOrphans(Date.parse('2025-01-01T00:00:00Z'))).rejects.toThrow('DB down');
    expect(objects.has(name)).toBe(true);
  });
});

describe('Storage selection', () => {
  afterEach(() => vi.unstubAllEnvs());
  const db = {} as PrismaService;
  it('fails closed on production local mode or missing bucket', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TASK_FILE_STORAGE', 'local');
    expect(() => createFileStorage(db)).toThrow('not permitted');
    vi.stubEnv('TASK_FILE_STORAGE', 's3');
    vi.stubEnv('TASK_S3_BUCKET', '');
    expect(() => createFileStorage(db)).toThrow('TASK_S3_BUCKET');
  });
  it('rejects a custom production endpoint', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TASK_FILE_STORAGE', 's3');
    vi.stubEnv('TASK_S3_BUCKET', 'taskflow-test-bucket');
    vi.stubEnv('TASK_S3_ENDPOINT', 'http://localhost:9000');
    expect(() => createFileStorage(db)).toThrow('only in development/test');
  });
  it('allows an explicitly disabled provider for isolated smoke testing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TASK_FILE_STORAGE', 'disabled');
    await expect(createFileStorage(db).read(key())).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
