import { randomBytes } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Ball } from '@krikbuzz/shared';
import pg from 'pg';
import { inject } from 'vitest';
import { openDatabase, type Database, type Db } from '../../src/db/client.js';
import { matches } from '../../src/db/schema.js';
import { COMETS, METEORS } from '../../src/db/seed-data.js';
import { loadEnv, type Env } from '../../src/env.js';
import { createLogger } from '../../src/logger.js';
import { readBallsAfter } from '../../src/matches/balls.js';

export const silentLogger = createLogger({ LOG_LEVEL: 'silent' });

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgres://unused/unused',
    JWT_SECRET: 'test-secret-test-secret-test-secret',
    ...overrides,
  });
}

export interface TestDb extends Database {
  url: string;
}

export async function createTestDb(max = 10): Promise<TestDb> {
  const adminUrl = inject('adminUrl');
  const name = `krikbuzz_test_${randomBytes(6).toString('hex')}`;
  const run = async (query: string) => {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await client.query(query);
    } finally {
      await client.end();
    }
  };
  await run(`create database ${name} template ${inject('templateDb')}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const database = openDatabase(url.href, max, silentLogger);
  return {
    ...database,
    url: url.href,
    close: async () => {
      await database.close();
      await run(`drop database if exists ${name} with (force)`);
    },
  };
}

export async function listen(app: RequestListener) {
  const server = createServer(app);
  await new Promise<void>((ready) => server.listen(0, ready));
  return {
    server,
    base: `http://localhost:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((done) => server.close(done));
    },
  };
}

export async function call(base: string, method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests assert the shape themselves
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
}

/** A small looping match by default: 1-over innings, so a few dozen balls cover several runs. */
export async function addMatch(db: Db, id: string, values: Partial<typeof matches.$inferInsert> = {}) {
  await db.insert(matches).values({
    id,
    title: id,
    teams: [COMETS, METEORS],
    status: 'live',
    oversPerInnings: 1,
    simStatus: 'running',
    loops: true,
    ...values,
  });
}

export async function allBalls(db: Db, matchId: string): Promise<Ball[]> {
  const all: Ball[] = [];
  for (;;) {
    const page = await readBallsAfter(db, matchId, all.at(-1)?.seq ?? 0);
    if (page.length === 0) return all;
    all.push(...page);
  }
}

export const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export async function until(what: string, check: () => boolean | Promise<boolean>, ms = 10_000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting until ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
