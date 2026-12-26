import { Ball, MatchSummary } from '@krikbuzz/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../../src/app.js';
import { InProcessBus } from '../../src/realtime/bus.js';
import { matches } from '../../src/db/schema.js';
import { seed } from '../../src/db/seed.js';
import { startOf } from '../../src/matches/service.js';
import { bowlNextBall } from '../../src/sim/bowl.js';
import { addMatch, call, createTestDb, listen, range, silentLogger, testEnv, type TestDb } from './helpers.js';

const env = testEnv({ ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'admin-password' });
let database: TestDb;
let api: Awaited<ReturnType<typeof listen>>;
let adminToken: string;
let fanToken: string;
const get = (path: string) => call(api.base, 'GET', path);
const simulate = (id: string, body?: unknown, token?: string) =>
  call(api.base, 'POST', `/api/matches/${id}/simulate`, body, token);

beforeAll(async () => {
  database = await createTestDb();
  await Promise.all([seed(database.db, env, silentLogger), seed(database.db, env, silentLogger)]);
  api = await listen(createApp({ env, db: database.db, bus: new InProcessBus(), logger: silentLogger }));
  const login = await call(api.base, 'POST', '/api/auth/login', {
    email: 'admin@example.com',
    password: 'admin-password',
  });
  adminToken = login.body.token;
  const fan = await call(api.base, 'POST', '/api/auth/signup', {
    email: 'fan@example.com',
    password: 'password1',
    name: 'Fan',
  });
  fanToken = fan.body.token;
});
afterAll(async () => {
  await api.close();
  await database.close();
});

test('the seed is repeatable and lists a live demo, an upcoming and a completed match', async () => {
  await seed(database.db, env, silentLogger);
  const { body } = await get('/api/matches');
  const list = body.matches.map((m: unknown) => MatchSummary.strict().parse(m)) as MatchSummary[];
  expect(list.map((m) => [m.id, m.status])).toEqual([
    ['demo', 'live'],
    ['kites-falcons', 'upcoming'],
    ['falcons-comets', 'completed'],
  ]);
});

test('the upcoming match is always in the future, however long the server runs', async () => {
  const hour = 3600_000;
  const first = new Date('2026-12-26T15:00:00Z');
  const upcoming = { status: 'upcoming' as const, startsAt: first };
  for (let now = first.getTime() - 24 * hour; now <= Date.parse('2027-02-01T00:00:00Z'); now += hour / 2) {
    const start = startOf(upcoming, now)!;
    expect(start.getTime()).toBeGreaterThan(now);
    expect(start.getTime() - now).toBeLessThanOrEqual(24 * hour);
    expect(start.toISOString()).toContain('T15:00:00');
  }
  expect(startOf({ ...upcoming, status: 'completed' }, first.getTime() + hour)).toEqual(first);

  // The same through the API, with no restart and no seeding in between.
  const lastWeek = new Date(Date.now() - 7 * 24 * hour);
  await database.db.update(matches).set({ startsAt: lastWeek }).where(eq(matches.id, 'kites-falcons'));
  const { matches: list } = (await get('/api/matches')).body;
  const { match } = (await get('/api/matches/kites-falcons')).body;
  for (const shown of [list.find((m: MatchSummary) => m.id === 'kites-falcons'), match]) {
    expect(Date.parse(shown.startsAt)).toBeGreaterThan(Date.now());
  }
});

test('match details include scoreboard, scorecard and latest seq, before and after play', async () => {
  const done = (await get('/api/matches/falcons-comets')).body;
  expect(done.latestSeq).toBeGreaterThan(100);
  expect(done.scorecard).toHaveLength(2);
  expect(done.scoreboard.result).toMatch(/won by|tied/);
  const upcoming = (await get('/api/matches/kites-falcons')).body;
  expect(upcoming).toMatchObject({ latestSeq: 0, scoreboard: null, scorecard: [] });
});

test('balls: everything after since, ascending; default is from the start', async () => {
  const { latestSeq } = (await get('/api/matches/falcons-comets')).body;
  const all = (await get('/api/matches/falcons-comets/balls')).body.balls as Ball[];
  all.forEach((b) => Ball.strict().parse(b));
  expect(all.map((b) => b.seq)).toEqual(range(1, latestSeq));
  const some = (await get('/api/matches/falcons-comets/balls?since=100')).body.balls as Ball[];
  expect(some).toEqual(all.slice(100));
  for (const since of [latestSeq, 999_999_999_999]) {
    expect((await get(`/api/matches/falcons-comets/balls?since=${since}`)).body).toEqual({ balls: [] });
  }
});

test('balls are never truncated, even over many pages', async () => {
  await addMatch(database.db, 'long', { simStatus: 'idle' });
  // 5,000 rows, ten pages. Only seq matters here, so copy one real ball.
  await database.pool.query(`
    insert into balls (match_id, seq, run_no, innings, over, ball_in_over, legal, free_hit, batter, non_striker,
                       bowler, runs_bat, extras_runs, total_runs, score)
    select 'long', n, 1, 1, 1, 1, true, false, batter, non_striker, bowler, 0, 0, 0, score
    from balls, generate_series(1, 5000) n where match_id = 'falcons-comets' and seq = 1`);
  const warnings: Error[] = [];
  const onWarning = (w: Error) => warnings.push(w);
  process.on('warning', onWarning);
  const { balls } = (await get('/api/matches/long/balls?since=0')).body;
  process.off('warning', onWarning);
  expect(warnings).toEqual([]); // e.g. listeners left behind while waiting for a slow reader
  expect(balls.map((b: Ball) => b.seq)).toEqual(range(1, 5000));
});

test('rows written before the compact format are returned unchanged', async () => {
  await addMatch(database.db, 'legacy', { simStatus: 'idle' });
  const [ball] = (await get('/api/matches/falcons-comets/balls?since=50')).body.balls as Ball[];
  await database.pool.query(
    `insert into balls (match_id, seq, run_no, innings, over, ball_in_over, legal, free_hit, batter, non_striker, bowler, runs_bat,
                        extras_type, extras_runs, total_runs, wicket_type, player_out, fielder, score, commentary, commentary_source, created_at)
     select 'legacy', 1, run_no, innings, over, ball_in_over, legal, free_hit, batter, non_striker, bowler, runs_bat,
            extras_type, extras_runs, total_runs, wicket_type, player_out, fielder, $1, $2, 'template', created_at
     from balls where match_id = 'falcons-comets' and seq = 51`,
    [JSON.stringify(ball!.score), 'An old line.'],
  );
  const { balls } = (await get('/api/matches/legacy/balls')).body;
  expect(balls).toEqual([{ ...ball, matchId: 'legacy', seq: 1, commentary: 'An old line.' }]);
});

test('the ball list is compressed', async () => {
  const res = await fetch(`${api.base}/api/matches/falcons-comets/balls`);
  expect(res.headers.get('content-encoding')).toMatch(/gzip|br/);
});

test('bad since is 400 and unknown matches are 404', async () => {
  for (const since of ['abc', '-1', '1.5', '1&since=2']) {
    expect((await get(`/api/matches/demo/balls?since=${since}`)).status).toBe(400);
  }
  for (const path of ['/api/matches/nope', '/api/matches/nope/balls']) {
    const res = await get(path);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('MATCH_NOT_FOUND');
  }
});

test('simulate: 401 without a token, 403 for a fan, 200 for an admin with an empty body', async () => {
  expect((await simulate('demo')).status).toBe(401);
  expect((await simulate('demo', undefined, fanToken)).status).toBe(403);
  const ok = await simulate('demo', undefined, adminToken);
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ matchId: 'demo', status: 'running' });
  expect((await simulate('demo', {}, adminToken)).status).toBe(200);
});

test('simulate: demo cannot be paused; bad actions and unknown matches are refused', async () => {
  const paused = await simulate('demo', { action: 'pause' }, adminToken);
  expect(paused.status).toBe(409);
  expect(paused.body.error.code).toBe('DEMO_ALWAYS_LIVE');
  expect((await simulate('demo', { action: 'explode' }, adminToken)).status).toBe(400);
  expect((await simulate('nope', {}, adminToken)).status).toBe(404);
});

test('simulate: another match can be started, paused and resumed', async () => {
  const status = async () =>
    (await database.db.select().from(matches).where(eq(matches.id, 'kites-falcons')))[0]!;
  expect((await simulate('kites-falcons', { action: 'resume' }, adminToken)).status).toBe(409);
  expect((await simulate('kites-falcons', undefined, adminToken)).body.status).toBe('running');
  expect(await status()).toMatchObject({ status: 'live', simStatus: 'running' });
  expect((await simulate('kites-falcons', { action: 'pause' }, adminToken)).body.status).toBe('paused');
  expect((await simulate('kites-falcons', { action: 'resume' }, adminToken)).body.status).toBe('running');
});

test('starting a completed match plays a new run and seq carries on', async () => {
  const { latestSeq } = (await get('/api/matches/falcons-comets')).body;
  await simulate('falcons-comets', undefined, adminToken);
  await database.db
    .update(matches)
    .set({ leaseOwner: 't', leaseExpiresAt: new Date(Date.now() + 60_000) })
    .where(eq(matches.id, 'falcons-comets'));
  const result = await bowlNextBall(database.db, {
    matchId: 'falcons-comets',
    owner: 't',
    leaseTtlMs: 1000,
    rng: Math.random,
  });
  expect(result).toMatchObject({ kind: 'bowled', ball: { seq: latestSeq + 1, runNo: 2 } });
});
