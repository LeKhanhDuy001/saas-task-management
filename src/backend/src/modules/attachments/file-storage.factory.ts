import { S3Client } from '@aws-sdk/client-s3';
import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { FileStoragePort } from './file-storage.port.js';
import { LocalFileStorage } from './local-file-storage.js';
import { S3FileStorage } from './s3-file-storage.js';

class DisabledFileStorage implements FileStoragePort {
  private unavailable(): never {
    throw new ServiceUnavailableException('Attachment storage is disabled');
  }
  async put(): Promise<void> { this.unavailable(); }
  async size(): Promise<number | undefined> { return this.unavailable(); }
  async finalize(): Promise<void> { this.unavailable(); }
  async read(): Promise<Buffer> { return this.unavailable(); }
  async remove(): Promise<void> { this.unavailable(); }
}

export function createFileStorage(db: PrismaService): FileStoragePort {
  const local = ['development', 'test'].includes(process.env.NODE_ENV ?? '');
  const driver = process.env.TASK_FILE_STORAGE ?? (local ? 'local' : 's3');
  if (driver === 'disabled') return new DisabledFileStorage(); // Isolated smoke tests only.
  if (driver === 'local') {
    if (!local) throw new Error('Local attachment storage is not permitted in production');
    return new LocalFileStorage(db);
  }
  if (driver !== 's3') throw new Error('Invalid TASK_FILE_STORAGE driver');

  const bucket = process.env.TASK_S3_BUCKET;
  if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)
      || bucket.includes('..')) {
    throw new Error('TASK_S3_BUCKET must name a private S3 bucket');
  }
  const endpoint = process.env.TASK_S3_ENDPOINT;
  if (endpoint && !local) throw new Error('Custom S3 endpoints are allowed only in development/test');
  const cleanup = process.env.TASK_S3_ORPHAN_CLEANUP_ENABLED;
  if (cleanup !== undefined && !['true', 'false', ''].includes(cleanup)) {
    throw new Error('TASK_S3_ORPHAN_CLEANUP_ENABLED must be true or false');
  }
  const client = new S3Client({
    region: process.env.AWS_REGION ?? 'ap-southeast-1',
    maxAttempts: 3,
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    // The SDK default credential chain obtains temporary credentials from the EC2 IAM role.
  });
  return new S3FileStorage(client, bucket, db, cleanup === 'true');
}
