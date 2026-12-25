import { pino } from 'pino';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { users } from '../../src/db/schema.js';
import { safeError } from '../../src/logger.js';
import { createTestDb, type TestDb } from './helpers.js';

let database: TestDb;
beforeAll(async () => void (database = await createTestDb(2)));
afterAll(() => database.close());

test('a failed query is logged without its values', async () => {
  const row = { email: 'private@example.com', name: 'x', passwordHash: 'secret-hash' };
  await database.db.insert(users).values(row);
  const err = await database.db.insert(users).values(row).then(() => null, (e: unknown) => e);
  let logged = '';
  pino({ serializers: { err: safeError } }, { write: (line: string) => void (logged += line) }).error({ err }, 'failed');
  expect(logged).toContain('duplicate key');
  expect(logged).toContain('insert into');
  expect(logged).not.toContain('private@example.com');
  expect(logged).not.toContain('secret-hash');
});
