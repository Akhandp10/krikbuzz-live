import { applyBall, createMatch, toScore, type Ball, type MatchState } from '@krikbuzz/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { matches } from '../../src/db/schema.js';
import { COMETS, METEORS } from '../../src/db/seed-data.js';
import { InProcessBus } from '../../src/realtime/bus.js';
import { bowlNextBall, leaseUntil } from '../../src/sim/bowl.js';
import { seededRng } from '../../src/sim/rng.js';
import { Simulator, type SimulatorOptions } from '../../src/sim/simulator.js';
import { addMatch, allBalls, createTestDb, range, silentLogger, until, type TestDb } from './helpers.js';

let database: TestDb;
let db: Db;
beforeAll(async () => {
  database = await createTestDb(20);
  db = database.db;
});
afterAll(() => database.close());

function simulator(owner: string, options: Partial<SimulatorOptions> = {}) {
  const bus = new InProcessBus();
  const published: Ball[] = [];
  bus.subscribe((e) => e.kind === 'ball' && published.push(e.ball));
  const sim = new Simulator({ db, bus, logger: silentLogger, owner, intervalMs: 10, leaseTtlMs: 600, leaseRenewMs: 150, ...options });
  return { sim, published };
}
const row = async (id: string) => (await db.select().from(matches).where(eq(matches.id, id)))[0]!;
const seqs = (balls: Ball[]) => balls.map((b) => b.seq);
/** Stops this match so other tests' simulators do not claim it. */
const retire = (id: string) => db.update(matches).set({ simStatus: 'idle' }).where(eq(matches.id, id));

test('loops through runs with contiguous seq, and published balls equal stored balls', async () => {
  await addMatch(db, 'loop');
  const { sim, published } = simulator('a');
  sim.start();
  await until('three runs are played', async () => (await row('loop')).currentRun >= 4);
  await sim.stop();
  await retire('loop');

  const stored = await allBalls(db, 'loop');
  expect(seqs(stored)).toEqual(range(1, stored.length));
  expect((await row('loop')).lastSeq).toBe(stored.length);
  const withoutTime = (b: Ball) => ({ ...b, ts: 0 });
  expect(published.map(withoutTime)).toEqual(stored.map(withoutTime));

  // Every run starts fresh although seq does not.
  for (const run of [1, 2, 3]) {
    const first = stored.find((b) => b.runNo === run)!;
    expect(first).toMatchObject({ innings: 1, over: 1, ballInOver: 1 });
    expect(first.score.runs).toBe(first.totalRuns);
    expect(stored.findLast((b) => b.runNo === run)!.score.result).not.toBeNull();
  }
});

test('stored balls replay through the engine to the stored state', async () => {
  await addMatch(db, 'replay', { oversPerInnings: 3, loops: false });
  const { sim } = simulator('a', { intervalMs: 10 });
  sim.start();
  await until('the match ends', async () => (await row('replay')).status === 'completed');
  await sim.stop();

  const stored = await allBalls(db, 'replay');
  const final = (await row('replay')).engineState as MatchState;
  let state = createMatch([COMETS, METEORS], 3, final.innings[0]!.battingTeam);
  for (const b of stored) {
    state = applyBall(state, b);
    expect(toScore(state)).toEqual(b.score);
  }
  expect(state).toEqual(final);
});

test('a match that does not loop stops, and gives up its lease', async () => {
  const finished = await row('replay');
  expect(finished).toMatchObject({ simStatus: 'idle', leaseOwner: null, status: 'completed' });
});

test('two simulators: only one bowls, and nothing is duplicated', async () => {
  await addMatch(db, 'duel');
  const a = simulator('a');
  const b = simulator('b');
  a.sim.start();
  b.sim.start();
  await until('40 balls are bowled', async () => (await row('duel')).lastSeq >= 40);
  await Promise.all([a.sim.stop(), b.sim.stop()]);
  await retire('duel');

  const stored = await allBalls(db, 'duel');
  expect(seqs(stored)).toEqual(range(1, stored.length));
  expect(Math.min(a.published.length, b.published.length)).toBe(0);
  expect(a.published.length + b.published.length).toBe(stored.length);
});

test('a graceful stop hands over at once; the next process resumes from the stored state', async () => {
  await addMatch(db, 'restart', { oversPerInnings: 5 });
  const a = simulator('a', { leaseTtlMs: 60_000 });
  a.sim.start();
  await until('10 balls are bowled', () => a.published.length >= 10);
  await a.sim.stop();
  const before = await row('restart');
  expect(before.leaseOwner).toBeNull();

  const b = simulator('b', { leaseTtlMs: 60_000 });
  b.sim.start();
  await until('10 more are bowled', () => b.published.length >= 10);
  await b.sim.stop();
  await retire('restart');

  expect(b.published[0]!.seq).toBe(before.lastSeq + 1);
  const stored = await allBalls(db, 'restart');
  expect(seqs(stored)).toEqual(range(1, stored.length));
});

test('after a crash the lease expires and another simulator takes over', async () => {
  await addMatch(db, 'crash');
  // A process that claimed the match and died: its lease is still valid for a while.
  await db
    .update(matches)
    .set({ leaseOwner: 'dead', leaseExpiresAt: leaseUntil(700) })
    .where(eq(matches.id, 'crash'));
  const b = simulator('b');
  b.sim.start();
  await new Promise((r) => setTimeout(r, 300));
  expect(b.published).toHaveLength(0);
  await until('the match is taken over', () => b.published.length > 3);
  await b.sim.stop();
  await retire('crash');
});

test('a lease shorter than the ball interval is kept alive by its own timer', async () => {
  await addMatch(db, 'slow');
  // The production timings: a shorter lease could expire for real when the test machine stalls.
  const timing = { intervalMs: 2500, leaseTtlMs: 1800, leaseRenewMs: 500 };
  const a = simulator('a', timing);
  const b = simulator('b', timing);
  a.sim.start();
  await until('a holds the match', () => a.published.length === 1);
  b.sim.start();
  await until('two more balls are bowled', () => a.published.length + b.published.length >= 3);
  await Promise.all([a.sim.stop(), b.sim.stop()]);
  await retire('slow');
  expect(b.published).toHaveLength(0);
  expect(seqs(a.published)).toEqual([1, 2, 3]);
});

test('a simulator that lost its lease cannot write a ball', async () => {
  await addMatch(db, 'fenced', { leaseOwner: 'new', leaseExpiresAt: new Date(Date.now() + 60_000) });
  const attempt = (owner: string) =>
    bowlNextBall(db, { matchId: 'fenced', owner, leaseTtlMs: 60_000, rng: seededRng(1) });
  expect(await attempt('old')).toEqual({ kind: 'lease-lost' });
  expect((await row('fenced')).lastSeq).toBe(0);
  expect((await attempt('new')).kind).toBe('bowled');

  await db.update(matches).set({ leaseExpiresAt: sql`clock_timestamp()` }).where(eq(matches.id, 'fenced'));
  expect(await attempt('new')).toEqual({ kind: 'lease-lost' });
  await retire('fenced');
});

test('a failing ball is retried and leaves no gap', async () => {
  await addMatch(db, 'flaky');
  let calls = 0;
  const rng = seededRng(5);
  const { sim, published } = simulator('a', {
    rng: () => {
      calls += 1;
      if (calls === 30 || calls === 31) throw new Error('boom');
      return rng();
    },
  });
  sim.start();
  await until('it recovers', () => calls > 31 && published.length >= 20);
  await sim.stop();
  await retire('flaky');
  expect(seqs(published)).toEqual(range(1, published.length));
});

test('keeps its schedule: the average gap stays close to the interval', async () => {
  await addMatch(db, 'steady');
  const { sim, published } = simulator('a', { intervalMs: 100, leaseTtlMs: 2000 });
  sim.start();
  await until('21 balls are bowled', () => published.length >= 21);
  await sim.stop();
  await retire('steady');
  // 1-over innings: these 20 gaps include innings breaks and at least one new run.
  expect(published[20]!.runNo).toBeGreaterThan(1);
  const average = (published[20]!.ts - published[0]!.ts) / 20;
  expect(average).toBeGreaterThan(90);
  expect(average).toBeLessThan(115);
});
