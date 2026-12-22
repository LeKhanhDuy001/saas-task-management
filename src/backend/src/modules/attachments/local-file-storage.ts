import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { link, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import { attachmentId, type FileStoragePort } from './file-storage.port.js';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class LocalFileStorage implements FileStoragePort {
  private readonly root: string;
  private timer?: NodeJS.Timeout;
  private cleaning = false;

  constructor(private readonly db: PrismaService) {
    const database = new URL(process.env.DATABASE_URL!);
    const namespace = createHash('sha256').update(database.host + database.pathname).digest('hex');
    this.root = join(process.env.TASK_FILES_DIR || join(tmpdir(), 'saas-task-files'), namespace);
  }

  onModuleInit() {
    if (!['test', 'development'].includes(process.env.NODE_ENV ?? '')) return;
    this.timer = setInterval(() => {
      void this.cleanup().catch(() => Logger.warn('Failed to clean up local Task uploads'));
    }, 15 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async cleanup() {
    if (this.cleaning) return;
    this.cleaning = true;
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      for (const id of await readdir(this.root)) {
        if (!isUUID(id)) continue;
        const info = await stat(this.path(id)).catch(() => undefined);
        if (!info || Date.now() - info.mtimeMs < 15 * 60_000) continue;
        if (!await this.db.attachment.count({ where: { id } })) await rm(this.path(id), { force: true });
      }
    } finally {
      this.cleaning = false;
    }
  }

  private path(id: string) {
    if (!['test', 'development'].includes(process.env.NODE_ENV ?? '')) {
      throw new ServiceUnavailableException('Local file storage requires a development environment');
    }
    if (!isUUID(id)) throw new NotFoundException();
    return join(this.root, id);
  }

  async put(key: string, bytes: Buffer) {
    const id = attachmentId(key);
    const final = this.path(id);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const temporary = this.path(randomUUID());
    try {
      await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
      // Publish a complete file only once. Retrying a URL cannot replace confirmed content.
      await link(temporary, final).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async size(key: string) {
    return stat(this.path(attachmentId(key))).then((file) => file.size).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
  }

  async finalize(key: string, expectedBytes: number) {
    if (await this.size(key) !== expectedBytes) throw new NotFoundException('Upload incomplete');
  }

  async read(key: string) {
    return readFile(this.path(attachmentId(key))).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') throw new NotFoundException();
      throw error;
    });
  }

  async remove(key: string) {
    await rm(this.path(attachmentId(key)), { force: true });
  }
}
