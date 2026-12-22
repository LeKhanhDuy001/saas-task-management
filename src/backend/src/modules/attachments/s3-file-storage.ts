import {
  DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command,
  PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { ConflictException, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { tryLockAttachment } from './attachment-lock.js';
import { attachmentId, MAX_ATTACHMENT_BYTES, type FileStoragePort } from './file-storage.port.js';

const STAGING = 'staging/';
const ORPHAN_AGE_MS = 48 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;

function status(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  return (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
}

function missing(error: unknown): boolean {
  return status(error) === 404 || (error instanceof Error && ['NoSuchKey', 'NotFound'].includes(error.name));
}

export class S3FileStorage implements FileStoragePort {
  private readonly logger = new Logger(S3FileStorage.name);
  private timer?: NodeJS.Timeout;
  private cleaning = false;
  private cursor?: string;
  private cleanupPromise?: Promise<void>;

  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    private readonly db: PrismaService,
    private readonly cleanupEnabled = false,
  ) {}

  onModuleInit() {
    if (!this.cleanupEnabled) return;
    this.timer = setInterval(() => {
      void this.cleanupOrphans().catch(() => this.logger.warn('Attachment orphan cleanup failed'));
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.cleanupPromise?.catch(() => undefined);
    this.client.destroy();
  }

  private validated(key: string) {
    attachmentId(key);
    return key;
  }

  private async head(key: string): Promise<number | undefined> {
    try {
      const response = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const size = response.ContentLength;
      if (size === undefined || size < 1 || size > MAX_ATTACHMENT_BYTES) {
        throw new ServiceUnavailableException('Invalid attachment object size');
      }
      return size;
    } catch (error) {
      if (missing(error)) return undefined;
      throw new ServiceUnavailableException('Attachment storage unavailable');
    }
  }

  private async writeOnce(key: string, bytes: Buffer): Promise<void> {
    if (bytes.length < 1 || bytes.length > MAX_ATTACHMENT_BYTES) {
      throw new ConflictException('Invalid attachment size');
    }
    try {
      await this.client.send(new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: bytes,
        ContentType: 'application/octet-stream',
        ContentLength: bytes.length,
        IfNoneMatch: '*',
      }), { abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      // A retried upload must never overwrite an object already written.
      if (status(error) === 412) return;
      throw new ServiceUnavailableException('Attachment storage unavailable');
    }
  }

  private async readObject(key: string): Promise<Buffer> {
    try {
      const response = await this.client.send(new GetObjectCommand({
        Bucket: this.bucket, Key: key,
      }), { abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!response.Body || response.ContentLength === undefined ||
          response.ContentLength < 1 || response.ContentLength > MAX_ATTACHMENT_BYTES) {
        if (response.Body && 'destroy' in response.Body) {
          (response.Body as { destroy(): void }).destroy();
        }
        throw new ServiceUnavailableException('Invalid attachment object');
      }
      const bytes = Buffer.from(await response.Body.transformToByteArray());
      if (bytes.length !== response.ContentLength) {
        throw new ServiceUnavailableException('Invalid attachment object size');
      }
      return bytes;
    } catch (error) {
      if (missing(error)) throw new NotFoundException('Attachment not found');
      throw new ServiceUnavailableException('Attachment storage unavailable');
    }
  }

  async put(key: string, bytes: Buffer) {
    await this.writeOnce(STAGING + this.validated(key), bytes);
  }

  async size(key: string) {
    this.validated(key);
    return (await this.head(key)) ?? this.head(STAGING + key);
  }

  async finalize(key: string, expectedBytes: number) {
    this.validated(key);
    const existing = await this.head(key);
    if (existing !== undefined) {
      if (existing !== expectedBytes) throw new ConflictException('Attachment size mismatch');
      return;
    }
    const bytes = await this.readObject(STAGING + key);
    if (bytes.length !== expectedBytes) throw new ConflictException('Upload incomplete');
    await this.writeOnce(key, bytes);
    if (await this.head(key) !== expectedBytes) throw new ConflictException('Upload incomplete');
    // Retain staging until the lifecycle rule expires it. If the database
    // transaction rolls back, retry can reuse the immutable permanent object.
  }

  async read(key: string) {
    return this.readObject(this.validated(key));
  }

  private async deleteObject(key: string) {
    try {
      await this.client.send(new DeleteObjectCommand({
        Bucket: this.bucket, Key: key,
      }), { abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      if (!missing(error)) throw new ServiceUnavailableException('Attachment storage unavailable');
    }
  }

  async remove(key: string) {
    this.validated(key);
    await Promise.all([this.deleteObject(key), this.deleteObject(STAGING + key)]);
  }

  // Opt-in, bounded and resumable. Staging is handled by a separate S3 lifecycle
  // rule. Permanent objects are never expired by age alone.
  async cleanupOrphans(now = Date.now()): Promise<void> {
    if (this.cleaning) return;
    this.cleaning = true;
    const task = this.sweepPage(now);
    this.cleanupPromise = task;
    try {
      await task;
    } finally {
      this.cleaning = false;
      this.cleanupPromise = undefined;
    }
  }

  private async sweepPage(now: number) {
    const result = await this.client.send(new ListObjectsV2Command({
      Bucket: this.bucket, Prefix: 'workspaces/', MaxKeys: 100,
      ContinuationToken: this.cursor,
    }), { abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    for (const object of result.Contents ?? []) {
      const key = object.Key;
      if (!key || !object.LastModified || now - object.LastModified.getTime() < ORPHAN_AGE_MS) continue;
      let id: string;
      try { id = attachmentId(key); } catch { continue; }
      await this.db.$transaction(async (tx) => {
        if (!await tryLockAttachment(tx, id)) return;
        // Check by UUID, not only object name, to conservatively protect any
        // attachment row. Database failures abort the cleanup without deleting.
        if (await tx.attachment.findUnique({ where: { id }, select: { id: true } })) return;
        await this.deleteObject(key);
      }, { timeout: 25_000 });
    }
    this.cursor = result.IsTruncated ? result.NextContinuationToken : undefined;
  }
}
