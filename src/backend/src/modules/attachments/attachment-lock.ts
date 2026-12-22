import type { Prisma } from '../../generated/prisma/client.js';

// Same lock is used for finalization and orphan cleanup so a pending database
// commit cannot race with deletion by the S3 reconciler.
export async function lockAttachment(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${id.toLowerCase()}::text, 0))`;
}

export async function tryLockAttachment(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtextextended(${id.toLowerCase()}::text, 0)) AS locked`;
  return rows[0]?.locked === true;
}
