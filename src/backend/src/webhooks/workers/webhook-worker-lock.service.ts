import { Injectable, Logger } from '@nestjs/common';
import { Client } from 'pg';

// Reserve this key pair for the TaskFlow Stripe webhook worker.
const LOCK_KEY = [20261215, 1207] as const;

@Injectable()
export class WebhookWorkerLockService {
  private readonly logger = new Logger(WebhookWorkerLockService.name);

  async runExclusive(execute: () => Promise<unknown>): Promise<boolean> {
    // Must point directly to the same PostgreSQL database used by Prisma.
    const connectionString = process.env.DIRECT_URL;
    if (!connectionString) {
      throw new Error('DIRECT_URL is required for the webhook worker');
    }

    // A dedicated session is necessary for a session-level advisory lock.
    const client = new Client({
      connectionString,
      connectionTimeoutMillis: 5_000,
      query_timeout: 5_000,
      keepAlive: true,
      application_name: 'taskflow-webhook-worker-lock',
    });

    let lost = false;
    let closing = false;
    const markLost = () => {
      if (!closing && !lost) {
        lost = true;
        this.logger.error('Webhook worker lock connection lost');
      }
    };
    client.on('error', markLost);
    client.on('end', markLost);

    try {
      await client.connect();
      const result = await client.query<{ acquired: boolean }>(
        'SELECT pg_try_advisory_lock($1::integer, $2::integer) AS acquired',
        [...LOCK_KEY],
      );

      if (lost) {
        throw new Error('Webhook worker lock connection lost');
      }
      if (result.rows[0]?.acquired !== true) {
        return false;
      }

      await execute();
      if (lost) {
        throw new Error('Webhook worker lock connection lost during execution');
      }
      return true;
    } finally {
      // Closing this dedicated session releases the advisory lock.
      closing = true;
      try {
        await client.end();
      } catch {
        // Do not hide the original processing error or log connection secrets.
        this.logger.error('Unable to close webhook worker lock connection');
      }
    }
  }
}
