import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../../src/app.js';
import { InProcessBus } from '../../src/realtime/bus.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createTestDb, listen, silentLogger, testEnv, type TestDb } from './helpers.js';

let database: TestDb;
let base: string;
let close: () => Promise<unknown>;

beforeAll(async () => {
  database = await createTestDb();
  ({ base, close } = await listen(
    createApp({ env: testEnv({ NODE_ENV: 'production', REDIS_URL: 'redis://localhost:1' }), db: database.db, bus: new InProcessBus(), logger: silentLogger }),
  ));
});
afterAll(async () => {
  await close();
  await database.close();
});

test('health is exactly { status: ok }', async () => {
  const res = await fetch(`${base}/api/health`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('details report the database and the bus really in use, whatever REDIS_URL says', async () => {
  const body = await (await fetch(`${base}/api/health/details`)).json();
  expect(body).toMatchObject({ database: 'ok', bus: 'in-process', serverTime: expect.any(Number) });
});

test('unknown endpoints and broken JSON use the error shape without a stack trace', async () => {
  const missing = await fetch(`${base}/api/nope`);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });

  const broken = await fetch(`${base}/api/nope`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{oops',
  });
  expect(broken.status).toBe(400);
  expect(await broken.json()).toEqual({ error: { code: 'INVALID_INPUT', message: expect.any(String) } });
});

test('migrations can run concurrently and repeatedly', async () => {
  await Promise.all([runMigrations(database.db), runMigrations(database.db)]);
});

test('the security policy is strict, but does not break the site when it is opened over plain http', async () => {
  const policy = (await fetch(`${base}/api/health`)).headers.get('content-security-policy')!;
  expect(policy).toContain("default-src 'self'");
  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain('upgrade-insecure-requests');
});
