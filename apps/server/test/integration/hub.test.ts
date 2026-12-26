import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ServerMessage, type Ball, type BallMessage } from '@krikbuzz/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { matches } from '../../src/db/schema.js';
import { InProcessBus, type Bus } from '../../src/realtime/bus.js';
import { CLOSE, Hub, type HubOptions } from '../../src/realtime/hub.js';
import { bowlNextBall } from '../../src/sim/bowl.js';
import { seededRng } from '../../src/sim/rng.js';
import { addMatch, createTestDb, range, silentLogger, until, type TestDb } from './helpers.js';

let database: TestDb;
const cleanups: (() => Promise<unknown>)[] = [];
beforeAll(async () => void (database = await createTestDb(20)));
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
afterAll(() => database.close());

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let matchCount = 0;
/** A match this test bowls by hand, holding a lease that never expires during the test. */
async function setup(options: Partial<HubOptions> = {}, bus: Bus = new InProcessBus()) {
  const matchId = `hub-${++matchCount}`;
  await addMatch(database.db, matchId, { oversPerInnings: 5, leaseOwner: 'test' });
  await database.db
    .update(matches)
    .set({ leaseExpiresAt: sql`clock_timestamp() + interval '1 hour'` })
    .where(eq(matches.id, matchId));
  const rng = seededRng(matchCount);
  const commit = async (): Promise<Ball> => {
    const result = await bowlNextBall(database.db, { matchId, owner: 'test', leaseTtlMs: 3_600_000, rng });
    if (result.kind !== 'bowled') throw new Error(result.kind);
    return result.ball;
  };
  const publish = (ball: Ball) => bus.publish({ kind: 'ball', matchId, ball });
  const bowl = async (count = 1) => {
    for (let i = 0; i < count; i++) publish(await commit());
  };
  const { hub, port } = await startHub(bus, options);
  return { matchId, bus, commit, publish, bowl, hub, port };
}

async function startHub(bus: Bus, options: Partial<HubOptions> = {}) {
  const server: Server = createServer();
  const hub = new Hub({ db: database.db, bus, logger: silentLogger, ...options });
  hub.attach(server);
  await new Promise<void>((r) => server.listen(0, r));
  cleanups.push(async () => {
    await hub.close();
    server.close();
  });
  return { hub, port: (server.address() as AddressInfo).port };
}

function watch(port: number, query: string) {
  const ws = new WebSocket(`ws://localhost:${port}/ws?${query}`);
  const messages: ServerMessage[] = [];
  const raw: string[] = [];
  ws.on('message', (data) => {
    raw.push(String(data));
    messages.push(ServerMessage.parse(JSON.parse(String(data))));
  });
  ws.on('error', () => {});
  const seqs = () => messages.filter((m): m is BallMessage => m.type === 'ball').map((m) => m.seq);
  return { ws, messages, raw, seqs, closed: once(ws, 'close') as Promise<[number, Buffer]> };
}

test('since=0 replays everything, then follows live, with valid messages', async () => {
  const { matchId, port, bowl } = await setup();
  await bowl(30);
  const fan = watch(port, `matchId=${matchId}&since=0`);
  await until('the replay arrives', () => fan.seqs().length === 30);
  await bowl(5);
  await until('live balls arrive', () => fan.seqs().length === 35);
  expect(fan.seqs()).toEqual(range(1, 35));
});

test('without since: a snapshot first, then only live balls', async () => {
  const { matchId, port, bowl } = await setup();
  await bowl(12);
  const fan = watch(port, `matchId=${matchId}`);
  await until('the snapshot arrives', () => fan.messages.length > 0);
  expect(fan.messages[0]).toMatchObject({ type: 'snapshot', latestSeq: 12, status: 'live' });
  expect(JSON.parse(fan.raw[0]!)).not.toHaveProperty('seq');
  await bowl(3);
  await until('live balls arrive', () => fan.seqs().length === 3);
  expect(fan.seqs()).toEqual([13, 14, 15]);
});

test('nothing overtakes the snapshot, and what arrived meanwhile follows it', async () => {
  const { matchId, port, bowl, bus } = await setup();
  await bowl(3);
  const first = watch(port, `matchId=${matchId}&since=3`); // Opens the room, so later messages reach it.
  await once(first.ws, 'open');
  await pause(50);
  let sent = 0;
  const chatter = setInterval(() => {
    const id = `00000000-0000-4000-8000-${String(++sent).padStart(12, '0')}`;
    bus.publish({ kind: 'message', matchId, message: { type: 'chat_removed', matchId, id } });
  }, 0);
  try {
    for (let i = 0; i < 20; i++) {
      const fan = watch(port, `matchId=${matchId}`);
      await until('messages after the snapshot', () => fan.messages.length > 3);
      expect(fan.messages.map((m) => m.type).slice(0, 4)).toEqual(['snapshot', 'chat_removed', 'chat_removed', 'chat_removed']);
      const ids = fan.messages.flatMap((m) => (m.type === 'chat_removed' ? [Number(m.id.slice(-12))] : []));
      expect(ids).toEqual(range(ids[0]!, ids.at(-1)!));
      fan.ws.close();
    }
  } finally {
    clearInterval(chatter);
  }
});

test('since ahead of the latest ball: only new live balls', async () => {
  const { matchId, port, bowl } = await setup();
  await bowl(5);
  const fan = watch(port, `matchId=${matchId}&since=999999999999`);
  await once(fan.ws, 'open');
  await pause(100);
  expect(fan.seqs()).toEqual([]);
  await bowl(2);
  await until('new balls arrive', () => fan.seqs().length === 2);
  expect(fan.seqs()).toEqual([6, 7]);
});

test('balls published DURING replay: no gap, duplicate or reordering, over many random runs', async () => {
  // Tiny pages and memory force many awaits, and force both the database and the memory path.
  const { matchId, port, bowl } = await setup({ replayPageSize: 7, recentSize: 10 });
  await bowl(60);
  let latest = 60;
  let bowling = true;
  const bowler = (async () => {
    while (bowling) {
      await bowl();
      latest += 1;
      await pause(Math.random() * 6);
    }
  })();

  let joinedDuringPlay = 0;
  for (let round = 0; round < 25; round++) {
    const fans = range(1, 8).map(() => {
      const since = Math.floor(Math.random() * (latest + 1));
      return { since, ...watch(port, `matchId=${matchId}&since=${since}`) };
    });
    const joinedAt = latest;
    await until('everyone is well past the replay', () => fans.every((f) => (f.seqs().at(-1) ?? 0) > joinedAt + 5));
    for (const fan of fans) {
      const seqs = fan.seqs();
      expect(seqs).toEqual(range(fan.since + 1, seqs.at(-1)!));
      joinedDuringPlay += 1;
      fan.ws.terminate();
    }
    await pause(Math.random() * 10);
  }
  bowling = false;
  await bowler;
  expect(joinedDuringPlay).toBe(200);
}, 60_000);

test('a bus that loses, repeats and reorders balls is repaired from Postgres', async () => {
  const { matchId, port, commit, publish } = await setup({ recentSize: 10 });
  const fan = watch(port, `matchId=${matchId}&since=0`);
  await once(fan.ws, 'open');
  const rng = seededRng(99);
  const held: Ball[] = [];
  for (let i = 0; i < 150; i++) {
    const ball = await commit();
    const luck = rng();
    if (luck < 0.2) continue; // lost
    if (luck < 0.4) {
      held.push(ball); // late
      continue;
    }
    publish(ball);
    if (luck < 0.6) publish(ball); // repeated
    held.splice(0).forEach(publish);
  }
  publish(await commit());
  await until('all balls arrive', () => fan.seqs().length >= 151);
  await pause(50);
  expect(fan.seqs()).toEqual(range(1, 151));
});

test('a lost final ball is found without waiting for another one', async () => {
  const { matchId, port, commit, bowl } = await setup({ silenceMs: 100 });
  await bowl(3);
  const fan = watch(port, `matchId=${matchId}&since=0`);
  await until('the replay arrives', () => fan.seqs().length === 3);
  await commit(); // Committed, never published.
  await until('the silent check finds it', () => fan.seqs().length === 4);
});

test('while another process bowls (a deploy), balls still arrive quickly', async () => {
  const { matchId, port, commit } = await setup({ bowledHere: () => false });
  const fan = watch(port, `matchId=${matchId}&since=0`);
  await once(fan.ws, 'open');
  for (let i = 1; i <= 3; i++) {
    await commit(); // Saved by the other process; our bus hears nothing.
    const startedAt = Date.now();
    await until(`ball ${i} arrives`, () => fan.seqs().length === i, 2_000);
    expect(Date.now() - startedAt).toBeLessThan(900);
  }
  expect(fan.seqs()).toEqual([1, 2, 3]);
});

test('reconnecting after a server restart continues exactly where the client was', async () => {
  const first = await setup();
  await first.bowl(10);
  const before = watch(first.port, `matchId=${first.matchId}&since=0`);
  await until('the first ten arrive', () => before.seqs().length === 10);
  await first.hub.close();
  expect((await before.closed)[0]).toBe(CLOSE.goingAway);

  await first.commit(); // Bowled while no hub was running.
  const second = await startHub(first.bus);
  const after = watch(second.port, `matchId=${first.matchId}&since=${before.seqs().at(-1)}`);
  await until('the missed ball arrives', () => after.seqs().length === 1);
  await first.bowl(2);
  await until('live balls arrive', () => after.seqs().length === 3);
  expect(after.seqs()).toEqual([11, 12, 13]);
});

test('bad requests are closed with a code the client can read', async () => {
  const { matchId, port } = await setup();
  const code = async (query: string) => (await watch(port, query).closed)[0];
  expect(await code('since=0')).toBe(CLOSE.badRequest);
  expect(await code(`matchId=${matchId}&since=abc`)).toBe(CLOSE.badRequest);
  expect(await code(`matchId=${matchId}&since=-1`)).toBe(CLOSE.badRequest);
  expect(await code('matchId=nope')).toBe(CLOSE.unknownMatch);

  const wrongPath = new WebSocket(`ws://localhost:${port}/other`);
  const [err] = (await once(wrongPath, 'error')) as [Error];
  expect(err.message).toContain('404');
});

test('every client is sent the identical string', async () => {
  const { matchId, port, bowl } = await setup();
  const fans = range(1, 5).map(() => watch(port, `matchId=${matchId}&since=0`));
  await Promise.all(fans.map((f) => once(f.ws, 'open')));
  await bowl(4);
  await until('all have four balls', () => fans.every((f) => f.seqs().length === 4));
  const ballsOf = (f: (typeof fans)[0]) => f.raw.filter((r) => r.startsWith('{"type":"ball"'));
  for (const fan of fans) expect(ballsOf(fan)).toEqual(ballsOf(fans[0]!));
});

test('a client that stops reading is dropped, and others are unaffected', async () => {
  const { matchId, port, bus, hub, bowl } = await setup({ maxBufferedBytes: 64 * 1024 });
  const slow = watch(port, `matchId=${matchId}`);
  const healthy = watch(port, `matchId=${matchId}`);
  await until('both joined', () => slow.messages.length > 0 && healthy.messages.length > 0);
  slow.ws.pause();
  // Large filler, so the operating system's own socket buffers fill up quickly.
  const filler = { type: 'presence', matchId, viewers: 1, filler: 'x'.repeat(256 * 1024) } as const;
  await until('the slow client is dropped', async () => {
    bus.publish({ kind: 'message', matchId, message: filler });
    await pause(5);
    return hub.viewers(matchId) === 1;
  });
  await bowl(2);
  await until('the healthy client still gets balls', () => healthy.seqs().length === 2);
  slow.ws.terminate();
});

test('a dead socket is terminated by the heartbeat; a responsive one stays', async () => {
  const { matchId, port, hub } = await setup({ pingIntervalMs: 60 });
  const dead = watch(port, `matchId=${matchId}`);
  const alive = watch(port, `matchId=${matchId}`);
  await until('both joined', () => dead.messages.length > 0 && alive.messages.length > 0);
  dead.ws.pause(); // Never answers a ping.
  await until('the dead one is removed', () => hub.viewers(matchId) === 1);
  await pause(200);
  expect(hub.viewers(matchId)).toBe(1);
  expect(alive.ws.readyState).toBe(WebSocket.OPEN);
  dead.ws.terminate();
});

test('presence reports the number of viewers', async () => {
  const { matchId, port } = await setup({ presenceIntervalMs: 30 });
  const a = watch(port, `matchId=${matchId}`);
  watch(port, `matchId=${matchId}`);
  await until('presence says two', () => a.messages.some((m) => m.type === 'presence' && m.viewers === 2));
});

test('an oversized message from a client closes only that client', async () => {
  const { matchId, port } = await setup();
  const fan = watch(port, `matchId=${matchId}`);
  await once(fan.ws, 'open');
  fan.ws.send('x'.repeat(5000));
  expect((await fan.closed)[0]).toBe(1009);
});
