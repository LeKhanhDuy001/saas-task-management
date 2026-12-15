import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { WebhookWorkerService } from './webhook-worker.service.js';
import { WebhookWorkerLockService } from './webhook-worker-lock.service.js';

@Injectable()
export class WebhookWorkerSchedulerService implements OnModuleDestroy {
  private readonly logger = new Logger(WebhookWorkerSchedulerService.name);
  private active = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;
  private pollMs = 5_000;
  private batchSize = 5;

  constructor(
    private readonly worker: WebhookWorkerService,
    private readonly lock: WebhookWorkerLockService,
  ) {}

  start(): void {
    if (this.active || this.inFlight) return;

    const enabled = process.env.WEBHOOK_WORKER_ENABLED ?? 'false';
    if (enabled !== 'true' && enabled !== 'false') {
      throw new Error('Invalid WEBHOOK_WORKER_ENABLED');
    }
    if (enabled !== 'true') return;

    if (!process.env.DIRECT_URL) {
      throw new Error('DIRECT_URL is required for the webhook worker');
    }

    this.pollMs = this.readInteger('WEBHOOK_WORKER_POLL_MS', 5_000, 1_000, 60_000);
    this.batchSize = this.readInteger('WEBHOOK_WORKER_BATCH_SIZE', 5, 1, 100);
    this.active = true;
    this.schedule();
    this.logger.log(`Webhook worker enabled: pollMs=${this.pollMs}, batchSize=${this.batchSize}`);
  }

  async stop(): Promise<void> {
    this.active = false;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    // Do not disconnect Prisma or release the lock while the batch is running.
    await this.inFlight;
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  private schedule(): void {
    if (!this.active) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const cycle = this.runCycle();
      this.inFlight = cycle;
      void cycle.then(() => {
        this.inFlight = undefined;
        this.schedule();
      });
    }, this.pollMs);
  }

  private async runCycle(): Promise<void> {
    try {
      await this.lock.runExclusive(async () => {
        // Shutdown may have started while acquiring the lock.
        if (this.active) {
          await this.worker.runOnce(this.batchSize);
        }
      });
    } catch {
      // Never log a raw connection string or Stripe secret.
      this.logger.error('Scheduled webhook cycle failed');
    }
  }

  private readInteger(name: string, fallback: number, min: number, max: number): number {
    const value = Number(process.env[name] ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`Invalid ${name}`);
    }
    return value;
  }
}
