import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Logger } from '../logger.js';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface Database {
  db: Db;
  pool: pg.Pool;
  close(): Promise<void>;
}

export function openDatabase(url: string, max: number, logger: Logger): Database {
  const pool = new pg.Pool({
    connectionString: url,
    max,
    connectionTimeoutMillis: 5_000,
    // A stuck query must not hold a match row lock (and so the ball feed) forever.
    statement_timeout: 10_000,
    idle_in_transaction_session_timeout: 10_000,
  });
  // Without this listener an idle connection dropped by Postgres would crash the process.
  pool.on('error', (err) => logger.error({ err }, 'idle postgres connection failed'));
  return { db: drizzle(pool, { schema }), pool, close: () => pool.end() };
}

/** The host may start us before the database, or restart it at any time. */
export async function waitForDatabase(db: Db, logger: Logger, attempts = 30): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await db.execute(sql`select 1`);
      return;
    } catch (err) {
      if (i >= attempts) throw err;
      logger.warn({ attempt: i, err }, 'database is not ready, waiting');
      await new Promise((r) => setTimeout(r, 2_000));
    }
  }
}
