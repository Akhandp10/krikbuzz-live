import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Db } from './client.js';

/** Walk up to find the folder: this file runs from src/db in development and dist or dist/db in production. */
function migrationsFolder(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, 'drizzle', 'meta', '_journal.json'))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error('drizzle migrations folder not found');
    dir = parent;
  }
  return join(dir, 'drizzle');
}

const MIGRATION_LOCK = 715_001;

/**
 * Two instances may boot at once during a deploy. The outer transaction holds a
 * transaction-scoped advisory lock (safe behind transaction poolers, unlike the
 * session kind) while the migrator works on a second connection.
 */
export async function runMigrations(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    // Waiting for another instance's migration may take longer than the normal limits.
    await tx.execute(sql`set local statement_timeout = 0`);
    await tx.execute(sql`set local idle_in_transaction_session_timeout = 0`);
    await tx.execute(sql`select pg_advisory_xact_lock(${MIGRATION_LOCK})`);
    await migrate(db, { migrationsFolder: migrationsFolder() });
  });
}
