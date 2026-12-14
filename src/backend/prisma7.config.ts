import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',

  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },

  datasource: {
    url:
      process.env.DIRECT_URL ??
      'postgresql://taskapp:taskapp_local_only@localhost:5432/saas_task',
  },
});