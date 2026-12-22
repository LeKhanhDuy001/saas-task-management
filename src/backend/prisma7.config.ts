import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { accessSync, constants } from 'node:fs';

function migrationUrl() {
  const direct = process.env.DIRECT_URL;
  const required = process.env.TASK_DB_TLS_REQUIRED ?? 'false';
  if (!['true', 'false'].includes(required)) throw new Error('TASK_DB_TLS_REQUIRED must be true or false');
  if (required === 'false') {
    return direct ?? 'postgresql://taskapp:taskapp_local_only@localhost:5432/saas_task';
  }
  if (!direct) throw new Error('DIRECT_URL is required for verified TLS');
  const url = new URL(direct);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid DIRECT_URL protocol');
  if ([...url.searchParams.keys()].some((name) => /^ssl/i.test(name) || name.toLowerCase() === 'uselibpqcompat')) {
    throw new Error('Remove SSL parameters from DIRECT_URL when TASK_DB_TLS_REQUIRED is true');
  }
  if (url.searchParams.has('host')) throw new Error('Do not override the TLS database hostname in DIRECT_URL');
  const path = process.env.TASK_DB_CA_FILE;
  if (!path) throw new Error('TASK_DB_CA_FILE is required for verified TLS');
  accessSync(path, constants.R_OK);
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslcert', path);
  url.searchParams.set('sslaccept', 'strict');
  return url.toString();
}

export default defineConfig({
  schema: 'prisma/schema.prisma',

  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },

  datasource: {
    url: migrationUrl(),
  },
});
