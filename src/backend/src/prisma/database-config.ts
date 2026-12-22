import { readFileSync } from 'node:fs';
import type { PoolConfig } from 'pg';

// The runtime pg driver receives explicit TLS options. Connection-string TLS
// parameters must not be mixed in because pg can override this SSL object.
export function databaseConfig(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not configured');
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid DATABASE_URL protocol');

  const required = env.TASK_DB_TLS_REQUIRED ?? (env.NODE_ENV === 'production' ? 'true' : 'false');
  if (!['true', 'false'].includes(required)) throw new Error('TASK_DB_TLS_REQUIRED must be true or false');
  const max = Number(env.TASK_DB_POOL_MAX ?? '10');
  if (!Number.isInteger(max) || max < 1 || max > 100) throw new Error('Invalid TASK_DB_POOL_MAX');
  const config: PoolConfig = { connectionString, max, connectionTimeoutMillis: 10_000 };
  if (required === 'true') {
    if ([...url.searchParams.keys()].some((name) => /^ssl/i.test(name) || name.toLowerCase() === 'uselibpqcompat')) {
      throw new Error('Remove SSL parameters from DATABASE_URL when TASK_DB_TLS_REQUIRED is true');
    }
    if (url.searchParams.has('host')) throw new Error('Do not override the TLS database hostname in DATABASE_URL');
    const path = env.TASK_DB_CA_FILE;
    if (!path) throw new Error('TASK_DB_CA_FILE is required for verified TLS');
    config.ssl = { ca: readFileSync(path, 'utf8'), rejectUnauthorized: true };
  }
  return config;
}
