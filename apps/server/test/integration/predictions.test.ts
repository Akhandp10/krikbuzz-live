import {
  applyBall,
  bucketOf,
  createMatch,
  currentInnings,
  pointsFor,
  type LeaderboardRow,
  type MatchState,
  type Prediction,
} from '@krikbuzz/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../../src/app.js';
import { matches, predictions } from '../../src/db/schema.js';
import { COMETS, METEORS } from '../../src/db/seed-data.js';
import { InProcessBus } from '../../src/realtime/bus.js';
import { bowlNextBall } from '../../src/sim/bowl.js';
import { nextDelivery } from '../../src/sim/delivery.js';
import { seededRng } from '../../src/sim/rng.js';
import type { Bowled } from '../../src/sim/simulator.js';
import { addMatch, call, createTestDb, listen, silentLogger, testEnv, type TestDb } from './helpers.js';

const env = testEnv();
let database: TestDb;
let api: Awaited<ReturnType<typeof listen>>;
beforeAll(async () => {
  database = await createTestDb(20);
  api = await listen(createApp({ env, db: database.db, bus: new InProcessBus(), logger: silentLogger }));
});
afterAll(async () => {
  await api.close();
  await database.close();
});

let count = 0;
async function newFan(name = 'Fan') {
  const res = await call(api.base, 'POST', '/api/auth/signup', {
    email: `fan${++count}@example.com`,
    password: 'password1',
    name,
  });
  return { id: res.body.user.id as string, token: res.body.token as string };
}

async function newMatch(oversPerInnings = 3) {
  const id = `p-${++count}`;
  await addMatch(database.db, id, { oversPerInnings, leaseOwner: 'test' });
  await database.db
    .update(matches)
    .set({ leaseExpiresAt: sql`clock_timestamp() + interval '1 hour'` })
    .where(eq(matches.id, id));
  const rng = seededRng(count);
  const bowl = async (): Promise<Bowled> => {
    const r = await bowlNextBall(database.db, { matchId: id, owner: 'test', leaseTtlMs: 3_600_000, rng });
    if (r.kind !== 'bowled') throw new Error(r.kind);
    return r;
  };
  const bowlUntil = async (done: (r: Bowled) => boolean) => {
    for (;;) {
      const r = await bowl();
      if (done(r)) return r;
    }
  };
  const predict = (token: string | undefined, innings: unknown, over: unknown, bucket: unknown = '6-10') =>
    call(api.base, 'POST', `/api/matches/${id}/predictions`, { innings, over, bucket }, token);
  const board = async (query = '') =>
    (await call(api.base, 'GET', `/api/matches/${id}/leaderboard${query}`)).body.leaderboard as LeaderboardRow[];
  const mine = async (token: string) =>
    (await call(api.base, 'GET', `/api/matches/${id}/predictions/me`, undefined, token)).body as {
      predictions: Prediction[];
      totals: { points: number; correct: number; played: number };
    };
  return { id, bowl, bowlUntil, predict, board, mine };
}

test('accepts the next over and the next innings; refuses the rest with the right codes', async () => {
  const m = await newMatch();
  const { token } = await newFan();
  await m.bowl();
  const ok = await m.predict(token, 1, 2);
  expect(ok.status).toBe(201);
  expect(ok.body.prediction).toMatchObject({ runNo: 1, innings: 1, over: 2, bucket: '6-10', status: 'open' });
  expect((await m.predict(token, 2, 1)).status).toBe(201);

  const code = async (innings: unknown, over: unknown, bucket?: unknown) => {
    const r = await m.predict(token, innings, over, bucket);
    return `${r.status} ${r.body.error.code}`;
  };
  expect(await code(1, 1)).toBe('409 PREDICTION_LOCKED');
  expect(await code(1, 3)).toBe('409 PREDICTION_NOT_OPEN');
  expect(await code(2, 2)).toBe('409 PREDICTION_NOT_OPEN');
  expect(await code(1, 2, '0-5')).toBe('409 ALREADY_PREDICTED');
  for (const bad of [[1, 2, '6-9'], [0, 2], [3, 1], [1, 0], [1, 1.5], ['1', 2]]) {
    expect(await code(bad[0], bad[1], bad[2] ?? '0-5')).toBe('400 INVALID_INPUT');
  }
  expect((await m.predict(undefined, 1, 2)).status).toBe(401);
  expect((await call(api.base, 'POST', '/api/matches/nope/predictions', { innings: 1, over: 1, bucket: '0-5' }, token)).status).toBe(404);
  // The refused second try did not overwrite the first.
  expect((await m.mine(token)).predictions.find((p) => p.over === 2)!.bucket).toBe('6-10');
});

test('of 20 simultaneous predictions by one fan, exactly one succeeds', async () => {
  const m = await newMatch();
  const { token } = await newFan();
  const results = await Promise.all(Array.from({ length: 20 }, () => m.predict(token, 1, 1)));
  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  expect(results.filter((r) => r.body.error?.code === 'ALREADY_PREDICTED')).toHaveLength(19);
});

test('a prediction that arrives while the first ball is being saved is refused', async () => {
  const m = await newMatch();
  const { token } = await newFan();
  let answered = false;
  let pending!: ReturnType<typeof m.predict>;
  await database.db.transaction(async (tx) => {
    // Play the part of the ball transaction, but stop between taking the lock and committing.
    await tx.select().from(matches).where(eq(matches.id, m.id)).for('update');
    pending = m.predict(token, 1, 1);
    void pending.then(() => (answered = true));
    await new Promise((r) => setTimeout(r, 150));
    expect(answered).toBe(false); // It waits for the ball instead of reading the old state.
    const before = createMatch([COMETS, METEORS], 3, 0);
    const after = applyBall(before, nextDelivery(before, seededRng(1)));
    await tx.update(matches).set({ engineState: after }).where(eq(matches.id, m.id));
  });
  expect((await pending).body.error.code).toBe('PREDICTION_LOCKED');
});

test('many fans racing real balls: nothing accepted is ever left unsettled', async () => {
  const m = await newMatch(2);
  const fans = await Promise.all(Array.from({ length: 8 }, () => newFan()));
  let playing = true;
  let accepted = 0;
  let slowestBall = 0;
  const racing = fans.map(async ({ token }) => {
    while (playing) {
      const [match] = await database.db.select().from(matches).where(eq(matches.id, m.id));
      const state = match!.engineState as MatchState | null;
      const inn = state && currentInnings(state);
      // Half aim at the over that is starting right now (the hardest moment), half at the next.
      const starting = inn ? Math.floor(inn.legalBalls / 6) + 1 : 1;
      const over = starting + (Math.random() < 0.5 ? 0 : 1);
      const r = await m.predict(token, inn?.number ?? 1, over);
      if (r.status === 201) accepted += 1;
      else expect(r.status).toBe(409);
    }
  });
  for (let i = 0; i < 120; i++) {
    const startedAt = performance.now();
    await m.bowl();
    slowestBall = Math.max(slowestBall, performance.now() - startedAt);
    await new Promise((r) => setTimeout(r, 5));
  }
  await m.bowlUntil((r) => r.state.result !== null);
  playing = false;
  await Promise.all(racing);

  const [row] = await database.db.select().from(matches).where(eq(matches.id, m.id));
  const left = await database.db
    .select()
    .from(predictions)
    .where(and(eq(predictions.matchId, m.id), eq(predictions.status, 'open')));
  // Only the not yet started next run may be open.
  expect(left.filter((p) => p.runNo <= row!.currentRun)).toEqual([]);
  expect(accepted).toBeGreaterThan(10);
  expect(slowestBall).toBeLessThan(1000); // Shared locks must not starve the ball.
});

test('scores each bucket on all runs of the over, exactly once', async () => {
  const m = await newMatch();
  const fans = { '0-5': await newFan('Low'), '6-10': await newFan('Mid'), '11+': await newFan('High') };
  const buckets = Object.keys(fans) as (keyof typeof fans)[];
  for (const b of buckets) await m.predict(fans[b].token, 1, 1, b);
  let total = 0;
  const end = await m.bowlUntil((r) => {
    total += r.ball.totalRuns;
    return r.facts.overEnded;
  });
  expect(end.messages[0]).toMatchObject({ type: 'over_result', innings: 1, over: 1, runs: total, bucket: bucketOf(total) });
  const check = async () => {
    for (const b of buckets) {
      const { predictions: list, totals } = await m.mine(fans[b].token);
      expect(list[0]).toMatchObject({ status: 'scored', points: pointsFor(b, total), overRuns: total });
      expect(totals.points).toBe(pointsFor(b, total));
    }
  };
  await check();
  await m.bowlUntil((r) => r.facts.overEnded); // More overs must not score it again.
  await check();
});

test('an innings that ends early: its short over is scored, unplayed ones are void', async () => {
  // Look for a chase that is won before its last over.
  for (;;) {
    const m = await newMatch(3);
    const { token } = await newFan();
    const picked = new Set<string>();
    const end = await m.bowlUntil((r) => {
      return r.state.result !== null;
    });
    // Second run, now predicting every over as soon as it opens.
    let last = end;
    do {
      for (const s of last.messages.flatMap((x) => (x.type === 'prediction_window' ? x.open : []))) {
        const key = `${s.runNo}.${s.innings}.${s.over}`;
        if (s.runNo === 2 && !picked.has(key) && (await m.predict(token, s.innings, s.over)).status === 201) picked.add(key);
      }
      last = await m.bowl();
    } while (!last.state.result);
    if (last.ball.innings !== 2 || last.ball.over === 3) continue;

    const { predictions: list } = await m.mine(token);
    const status = (over: number) => list.find((p) => p.innings === 2 && p.over === over)?.status;
    expect(status(last.ball.over)).toBe('scored');
    expect(status(last.ball.over + 1)).toBe('void');
    expect(list.find((p) => p.innings === 2 && p.over === last.ball.over)!.overRuns).toBe(last.facts.overRuns);
    return;
  }
});

test('the next loop allows the same over again, and scope=run counts only that loop', async () => {
  const m = await newMatch(1);
  const { token } = await newFan();
  expect((await m.predict(token, 1, 1)).status).toBe(201);
  await m.bowlUntil((r) => r.state.result !== null);
  const again = await m.predict(token, 1, 1);
  expect(again.status).toBe(201);
  expect(again.body.prediction.runNo).toBe(2);
  await m.bowlUntil((r) => r.facts.overEnded);
  expect((await m.board())[0]!.played).toBe(2);
  expect((await m.board('?scope=run'))[0]!.played).toBe(1);
  expect((await call(api.base, 'GET', `/api/matches/${m.id}/leaderboard?scope=x`)).status).toBe(400);
});

test('leaderboard order: points, correct, who got there first; equal fans share a rank', async () => {
  const m = await newMatch();
  const [early, late, sharp, tieA, tieB, waiting] = await Promise.all(
    ['Early', 'Late', 'Sharp', 'TieA', 'TieB', 'Waiting'].map((n) => newFan(n)),
  );
  const give = (userId: string, over: number, points: number, minute: number) => ({
    userId, matchId: m.id, runNo: 1, innings: 1, over, bucket: '0-5' as const, status: 'scored' as const, points,
    overRuns: 1, scoredAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  });
  await database.db.insert(predictions).values([
    // 9 points each from three near misses; Early got the last of them sooner.
    ...[1, 2, 3].map((o) => give(early!.id, o, 3, o)),
    ...[1, 2, 3].map((o) => give(late!.id, o, 3, o + 5)),
    give(late!.id, 4, 0, 30),
    ...[1, 2].map((o) => give(sharp!.id, o, 10, 40 + o)),
    give(tieA!.id, 1, 3, 1),
    give(tieB!.id, 1, 3, 1),
    { userId: waiting!.id, matchId: m.id, runNo: 1, innings: 1, over: 9, bucket: '0-5' as const },
  ]);
  const rows = await m.board();
  expect(rows.map((r) => [r.rank, r.name, r.points, r.correct, r.played])).toEqual([
    [1, 'Sharp', 20, 2, 2],
    [2, 'Early', 9, 0, 3],
    [3, 'Late', 9, 0, 4],
    [4, 'TieA', 3, 0, 1],
    [4, 'TieB', 3, 0, 1],
    [6, 'Waiting', 0, 0, 0],
  ]);
  await database.db.delete(predictions).where(inArray(predictions.userId, [early!.id]));
});

test('the window is announced only when it changes, and match details agree with it', async () => {
  const m = await newMatch();
  const first = await m.bowl();
  expect(first.messages).toMatchObject([{ type: 'prediction_window', open: [{ over: 2 }, { innings: 2, over: 1 }] }]);
  const second = await m.bowl();
  expect(second.messages).toEqual([]);
  const { body } = await call(api.base, 'GET', `/api/matches/${m.id}`);
  expect(body.predictionWindow).toEqual(first.messages[0]!.type === 'prediction_window' && first.messages[0]!.open);
});
