import { AuthResponse } from '@krikbuzz/shared';
import { eq } from 'drizzle-orm';
import express from 'express';
import { SignJWT, UnsecuredJWT } from 'jose';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../../src/app.js';
import { InProcessBus } from '../../src/realtime/bus.js';
import { createGuards, currentUser } from '../../src/auth/middleware.js';
import { createTokens } from '../../src/auth/tokens.js';
import { users } from '../../src/db/schema.js';
import { seed } from '../../src/db/seed.js';
import { errorHandler } from '../../src/http/errors.js';
import { call, createTestDb, listen, silentLogger, testEnv, type TestDb } from './helpers.js';

const env = testEnv({ ADMIN_EMAIL: 'Boss@Example.com', ADMIN_PASSWORD: 'admin-password' });
const tokens = createTokens(env.JWT_SECRET);
let database: TestDb;
let api: Awaited<ReturnType<typeof listen>>;
let guarded: Awaited<ReturnType<typeof listen>>;

const post = (path: string, body: unknown) => call(api.base, 'POST', path, body);
const fan = (email: string) => ({ email, password: 'password1', name: 'Asha' });

beforeAll(async () => {
  database = await createTestDb();
  await seed(database.db, env, silentLogger);
  api = await listen(createApp({ env, db: database.db, bus: new InProcessBus(), logger: silentLogger }));

  const app = express();
  const guards = createGuards(database.db, tokens);
  app.get('/user', guards.requireUser, (req, res) => void res.json(currentUser(req)));
  app.get('/admin', guards.requireAdmin, (req, res) => void res.json(currentUser(req)));
  app.use(errorHandler(silentLogger));
  guarded = await listen(app);
});
afterAll(async () => {
  await api.close();
  await guarded.close();
  await database.close();
});

test('signup then login, with the email treated case-insensitively', async () => {
  const created = await post('/api/auth/signup', fan(' Asha@Example.com '));
  expect(created.status).toBe(201);
  expect(AuthResponse.strict().parse(created.body).user).toMatchObject({
    email: 'asha@example.com',
    name: 'Asha',
    role: 'fan',
  });
  const back = await post('/api/auth/login', { email: 'ASHA@example.com', password: 'password1' });
  expect(back.status).toBe(200);
  expect(back.body.user).toEqual(created.body.user);
});

test('signup can never create an admin', async () => {
  const res = await post('/api/auth/signup', { ...fan('sneaky@example.com'), role: 'admin' });
  expect(res.body.user.role).toBe('fan');
  const [row] = await database.db.select().from(users).where(eq(users.email, 'sneaky@example.com'));
  expect(row!.role).toBe('fan');
});

test('of many simultaneous signups with one email, exactly one succeeds', async () => {
  const results = await Promise.all(
    Array.from({ length: 6 }, () => post('/api/auth/signup', fan('race@example.com'))),
  );
  expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
});

test('bad credentials look the same whether or not the email exists', async () => {
  await post('/api/auth/signup', fan('known@example.com'));
  const wrong = await post('/api/auth/login', { email: 'known@example.com', password: 'nope' });
  const unknown = await post('/api/auth/login', { email: 'ghost@example.com', password: 'nope' });
  expect(wrong.status).toBe(401);
  expect(unknown.status).toBe(401);
  expect(unknown.body).toEqual(wrong.body);
});

test('invalid signup input is a 400', async () => {
  for (const bad of [
    {},
    { ...fan('a@b.co'), password: 'short' },
    { ...fan('not-an-email') },
    { ...fan('a@b.co'), name: '  ' },
  ]) {
    const res = await post('/api/auth/signup', bad);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
  }
});

test('passwords are stored as argon2id hashes', async () => {
  await post('/api/auth/signup', fan('hash@example.com'));
  const [row] = await database.db.select().from(users).where(eq(users.email, 'hash@example.com'));
  expect(row!.passwordHash).toMatch(/^\$argon2id\$/);
});

test('guards: 401 without a valid token, 403 for a fan, 200 for the seeded admin', async () => {
  const { body } = await post('/api/auth/signup', fan('guard@example.com'));
  const admin = await post('/api/auth/login', { email: 'boss@example.com', password: 'admin-password' });
  const get = (path: string, token?: string) => call(guarded.base, 'GET', path, undefined, token);

  expect((await get('/user')).status).toBe(401);
  expect((await get('/user', body.token)).body.email).toBe('guard@example.com');
  expect((await get('/admin')).status).toBe(401);
  expect((await get('/admin', body.token)).status).toBe(403);
  expect((await get('/admin', admin.body.token)).status).toBe(200);
});

test('forged, unsigned and expired tokens are rejected', async () => {
  const { body } = await post('/api/auth/signup', fan('forge@example.com'));
  const id = body.user.id as string;
  const key = (s: string) => new TextEncoder().encode(s);
  const sign = (secret: string, exp: string) =>
    new SignJWT({ role: 'admin' }).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setExpirationTime(exp).sign(key(secret));
  const bad = [
    await sign('another-secret-another-secret-1234', '1h'),
    await sign(env.JWT_SECRET, '-1s'),
    new UnsecuredJWT({}).setSubject(id).setExpirationTime('1h').encode(),
    'garbage',
  ];
  for (const token of bad) {
    expect((await call(guarded.base, 'GET', '/user', undefined, token)).status).toBe(401);
  }
  // Even a correctly signed token cannot carry a role: the database decides.
  const claimsAdmin = await sign(env.JWT_SECRET, '1h');
  expect((await call(guarded.base, 'GET', '/admin', undefined, claimsAdmin)).status).toBe(403);
});

test('a role change applies to tokens that already exist', async () => {
  const { body } = await post('/api/auth/signup', fan('promoted@example.com'));
  await database.db.update(users).set({ role: 'admin' }).where(eq(users.id, body.user.id));
  expect((await call(guarded.base, 'GET', '/admin', undefined, body.token)).status).toBe(200);
});

test('auth is rate limited per IP with Retry-After', async () => {
  const limited = await listen(
    createApp({ env: testEnv({ AUTH_RATE_LIMIT_MAX: '2' }), db: database.db, bus: new InProcessBus(), logger: silentLogger }),
  );
  const attempt = () => call(limited.base, 'POST', '/api/auth/login', { email: 'x@y.co', password: 'z' });
  await attempt();
  await attempt();
  const third = await attempt();
  expect(third.status).toBe(429);
  expect(third.body.error.code).toBe('RATE_LIMITED');
  expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
  await limited.close();
});
