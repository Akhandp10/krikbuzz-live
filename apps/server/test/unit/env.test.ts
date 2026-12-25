import { expect, test } from 'vitest';
import { loadEnv } from '../../src/env.js';

const valid = { DATABASE_URL: 'postgres://u:p@localhost/db', JWT_SECRET: 'x'.repeat(32) };

test('fills defaults and treats empty optional values as unset', () => {
  const env = loadEnv({ ...valid, REDIS_URL: '', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' });
  expect(env).toMatchObject({ PORT: 3000, BALL_INTERVAL_MS: 2500, MIGRATE_ON_START: true });
  expect(env.REDIS_URL).toBeUndefined();
});

test('names the bad variable without printing its value', () => {
  expect(() => loadEnv({ ...valid, JWT_SECRET: 'short-secret' })).toThrow(/JWT_SECRET/);
  expect(() => loadEnv({ ...valid, JWT_SECRET: 'short-secret' })).not.toThrow(/short-secret/);
});

test('rejects half an admin and a lease with no room for a late renewal', () => {
  expect(() => loadEnv({ ...valid, ADMIN_EMAIL: 'a@b.co' })).toThrow(/set together/);
  expect(() => loadEnv({ ...valid, LEASE_TTL_MS: '1000' })).toThrow(/LEASE_TTL_MS/);
});
