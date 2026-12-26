import type { Ball, Score } from '@krikbuzz/shared';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MatchDetails } from '../src/api.js';
import { backoffDelay, LiveFeed } from '../src/live/feed.js';

const batter = { name: 'A', runs: 0, balls: 0 };
const score = (runs: number): Score => ({
  innings: 1, battingTeam: 'KCO', bowlingTeam: 'MME', runs, wickets: 0, overs: '0.1', runRate: '0.00', target: null,
  runsNeeded: null, ballsLeft: 1, requiredRate: null, striker: batter, nonStriker: batter, bowler: null, thisOver: [],
  freeHit: false, inningsEnded: false, result: null,
});
const ball = (seq: number): Ball => ({
  seq, matchId: 'demo', runNo: 1, innings: 1, over: 1, ballInOver: 1, display: '0.1', legal: true, freeHit: false,
  batter: 'A', nonStriker: 'B', bowler: 'C', runsBat: 0, extrasType: null, extrasRuns: 0, totalRuns: 0, wicket: null,
  score: score(seq), commentary: null, commentarySource: null, ts: 0,
});

/** One open over, numbered after the ball it belongs to, so tests can tell answers apart. */
const slots = (seq: number) => [{ runNo: 1, innings: 1, over: seq }];

class FakeSocket {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  closed = false;
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  constructor(readonly since: number) {}
  close() {
    this.closed = true;
  }
  balls(...seqs: number[]) {
    for (const seq of seqs) this.onmessage?.({ data: JSON.stringify({ type: 'ball', ...ball(seq) }) });
  }
}

function setup(latest: number) {
  const sockets: FakeSocket[] = [];
  const server = { latest, down: false };
  const fail = () => Promise.reject(new Error('network'));
  const getBalls = vi.fn((since: number) =>
    server.down
      ? fail()
      : Promise.resolve(Array.from({ length: server.latest - since }, (_, i) => ball(since + 1 + i))),
  );
  const getDetails = vi.fn(() =>
    server.down ? fail() : Promise.resolve({ latestSeq: server.latest, scoreboard: score(server.latest), predictionWindow: slots(server.latest), summaries: [] as MatchDetails['summaries'] } as MatchDetails),
  );
  const feed = new LiveFeed({
    getDetails,
    getBalls,
    openSocket: (since) => {
      const socket = new FakeSocket(since);
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    random: () => 0.5,
  });
  const seqs = () => feed.getSnapshot().balls.map((b) => b.seq);
  const status = () => feed.getSnapshot().status;
  return { feed, sockets, server, getBalls, getDetails, seqs, status };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Connected, caught up to ball 5 and live. */
async function liveAtFive() {
  const t = setup(5);
  t.feed.start();
  await tick();
  t.sockets[0]!.onopen!();
  t.sockets[0]!.balls(1, 2, 3, 4, 5);
  await tick();
  expect(t.status()).toBe('live');
  return t;
}

test('a first visit asks for recent balls only', async () => {
  const t = setup(1000);
  t.feed.start();
  await tick();
  expect(t.sockets[0]!.since).toBe(940);
  expect(t.feed.getSnapshot().score!.runs).toBe(1000); // The score shows before any ball arrives.
});

test('shows catching up until the latest ball, then live', async () => {
  const t = setup(5);
  t.feed.start();
  await tick();
  expect(t.status()).toBe('connecting');
  t.sockets[0]!.onopen!();
  t.sockets[0]!.balls(1, 2);
  await tick();
  expect(t.status()).toBe('catching-up');
  t.sockets[0]!.balls(3, 4, 5);
  expect(t.status()).toBe('live');
});

test('reconnects from the last ball it has', async () => {
  const t = await liveAtFive();
  t.sockets[0]!.onclose!();
  expect(t.status()).toBe('reconnecting');
  t.server.latest = 8;
  await tick(500);
  expect(t.sockets[1]!.since).toBe(5);
  t.sockets[1]!.onopen!();
  t.sockets[1]!.balls(6, 7, 8);
  await tick();
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(t.status()).toBe('live');
});

test('ignores duplicates, old balls, and messages it does not understand', async () => {
  const t = await liveAtFive();
  t.sockets[0]!.balls(5, 3, 6, 6);
  for (const data of ['{oops', '{"type":"future"}', '{"type":"ball","seq":7}']) t.sockets[0]!.onmessage!({ data });
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5, 6]);
});

test('fills a gap over REST and keeps the balls that arrived early', async () => {
  const t = await liveAtFive();
  t.server.latest = 7; // The early balls 8 and 9 are newer than what REST returns.
  t.sockets[0]!.balls(8, 9);
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5]);
  await tick();
  expect(t.getBalls).toHaveBeenCalledWith(5);
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('if filling a gap fails, it reconnects and replays instead', async () => {
  const t = await liveAtFive();
  t.server.down = true;
  t.sockets[0]!.balls(8);
  await tick();
  expect(t.status()).toBe('reconnecting');
  t.server.down = false;
  await tick(500);
  expect(t.sockets[1]!.since).toBe(5);
});

test('waking up reconnects at once instead of waiting for the backoff', async () => {
  const t = await liveAtFive();
  t.sockets[0]!.onclose!();
  t.feed.wake();
  await tick();
  expect(t.sockets).toHaveLength(2);
  await tick(5000);
  expect(t.sockets).toHaveLength(2); // The old retry timer did not open another one.
});

test('a silent socket is replaced only if balls were missed', async () => {
  const t = await liveAtFive();
  await tick(20_000);
  expect(t.sockets).toHaveLength(1); // Paused match: silence is correct.
  t.server.latest = 6;
  await tick(9_000);
  expect(t.sockets[0]!.closed).toBe(true);
  expect(t.sockets[1]!.since).toBe(5);
});

test('losing the network drops the socket; late data from it is ignored', async () => {
  const t = await liveAtFive();
  t.feed.networkLost();
  expect(t.status()).toBe('reconnecting');
  t.sockets[0]!.balls(6);
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5]);
});

test('a failed first load is reported and retried; an unknown match is not retried', async () => {
  const t = setup(5);
  t.server.down = true;
  t.feed.start();
  await tick();
  expect(t.feed.getSnapshot().failure).toBe('unreachable');
  t.server.down = false;
  await tick(1000);
  expect(t.sockets).toHaveLength(1);
  expect(t.feed.getSnapshot().failure).toBeNull();

  const missing = setup(5);
  missing.getDetails.mockRejectedValue(Object.assign(new Error(), { status: 404 }));
  missing.feed.start();
  await tick(60_000);
  expect(missing.feed.getSnapshot().failure).toBe('not-found');
  expect(missing.getDetails).toHaveBeenCalledTimes(1);
});

test('stop and start again (React strict mode) leaves exactly one socket', async () => {
  const t = setup(5);
  t.feed.start();
  t.feed.stop();
  t.feed.start();
  await tick(5000);
  expect(t.sockets.filter((s) => !s.closed)).toHaveLength(1);
});

test('the prediction window follows the newest ball, and other messages reach listeners', async () => {
  const t = await liveAtFive();
  const heard: string[] = [];
  t.feed.onMessage((m) => heard.push(m.type));
  const send = (ballSeq: number) =>
    t.sockets[0]!.onmessage!({
      data: JSON.stringify({ type: 'prediction_window', matchId: 'demo', ballSeq, open: slots(ballSeq) }),
    });
  send(9);
  send(7); // Late: must not replace the newer one.
  expect(t.feed.getSnapshot().openOvers).toEqual(slots(9));
  expect(heard).toEqual(['prediction_window', 'prediction_window']);

  // Missed while away: learned again on reconnect.
  t.sockets[0]!.onclose!();
  t.server.latest = 12;
  await tick(500);
  t.sockets[1]!.onopen!();
  await tick();
  expect(t.feed.getSnapshot().openOvers).toEqual(slots(12));
});

test('later commentary replaces the line of its ball only', async () => {
  const t = await liveAtFive();
  const send = (ballSeq: number, text: string) =>
    t.sockets[0]!.onmessage!({ data: JSON.stringify({ type: 'commentary', matchId: 'demo', ballSeq, text, source: 'ai' }) });
  send(4, 'Better.');
  send(99, 'For a ball we do not have.');
  expect(t.feed.getSnapshot().balls.map((b) => b.commentary)).toEqual([null, null, null, 'Better.', null]);
});

test('earlier balls are put in front, survive new balls, and do not move the live position', async () => {
  const t = setup(1000);
  t.feed.start();
  await tick();
  t.sockets[0]!.onopen!();
  t.sockets[0]!.balls(...Array.from({ length: 60 }, (_, i) => 941 + i));
  for (let i = 0; i < 4; i++) await t.feed.loadEarlier();
  t.sockets[0]!.balls(1001);
  const seqs = t.seqs();
  expect(seqs[0]).toBe(461);
  expect(seqs).toEqual(seqs.map((_, i) => 461 + i));
  expect(t.feed.getSnapshot().lastSeq).toBe(1001);
});

test('says something every few minutes, so a free host does not fall asleep while people watch', async () => {
  const t = await liveAtFive();
  await tick(15 * 60_000);
  expect(t.sockets[0]!.sent.length).toBeGreaterThanOrEqual(3);
  t.feed.stop();
  const before = t.sockets[0]!.sent.length;
  await tick(15 * 60_000);
  expect(t.sockets[0]!.sent).toHaveLength(before);
});

test('three failed sockets with a working API: polls, keeps trying, and switches back without gap or repeat', async () => {
  const t = await liveAtFive();
  t.sockets[0]!.onclose!();
  for (let i = 1; i <= 2; i++) {
    await tick(2_000);
    t.sockets.at(-1)!.onclose!();
  }
  await tick();
  expect(t.status()).toBe('polling');
  t.server.latest = 7;
  await tick(3_100);
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  const before = t.sockets.length;
  await tick(20_000);
  expect(t.sockets.length).toBeGreaterThan(before);

  // The network allows sockets again. This one replays from where it was opened.
  t.server.latest = 9;
  await tick(3_100);
  const known = t.sockets.length;
  while (t.sockets.length === known) await tick(200);
  const socket = t.sockets.at(-1)!;
  socket.onopen!();
  await tick();
  expect(t.status()).toBe('polling'); // Open is not enough: it has to deliver.
  socket.balls(8, 9, 10);
  await tick();
  expect(t.status()).toBe('live');
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  t.getBalls.mockClear();
  await tick(4_000);
  expect(t.getBalls).not.toHaveBeenCalled();
});

test('while polling, AI lines written after their ball still arrive', async () => {
  const t = await liveAtFive();
  t.sockets[0]!.onclose!();
  for (let i = 1; i <= 2; i++) {
    await tick(2_000);
    t.sockets.at(-1)!.onclose!();
  }
  await tick();
  expect(t.status()).toBe('polling');
  t.getBalls.mockImplementation((since: number) =>
    Promise.resolve([1, 2, 3, 4, 5, 6].filter((s) => s > since).map((s) => (s === 4 ? { ...ball(4), commentary: 'A fine line.', commentarySource: 'ai' as const } : ball(s)))),
  );
  await tick(3_100);
  expect(t.seqs()).toEqual([1, 2, 3, 4, 5, 6]);
  expect(t.feed.getSnapshot().balls[3]).toMatchObject({ seq: 4, commentary: 'A fine line.', commentarySource: 'ai' });
});

test('sockets that hang or open without ever delivering count as failures too', async () => {
  const t = setup(5);
  t.feed.start();
  await tick();
  await tick(9_000); // Never opened.
  t.server.latest = 6;
  for (let i = 0; i < 6 && t.status() !== 'polling'; i++) {
    t.sockets.at(-1)!.onopen?.(); // Opens, then stays silent although a ball was bowled.
    t.server.latest += 1;
    await tick(9_000);
  }
  expect(t.status()).toBe('polling');
  await tick(3_100);
  expect(t.feed.getSnapshot().lastSeq).toBe(t.server.latest);
});

test('polling says reconnecting while the API is down as well, and recovers', async () => {
  const t = await liveAtFive();
  t.server.down = true;
  t.sockets[0]!.onclose!();
  for (let i = 1; i <= 2; i++) {
    await tick(2_000);
    t.sockets.at(-1)!.onclose!();
  }
  await tick(100);
  expect(t.status()).toBe('reconnecting');
  t.server.down = false;
  await tick(3_100);
  expect(t.status()).toBe('polling');
  t.feed.stop();
  t.getBalls.mockClear();
  await tick(10_000);
  expect(t.getBalls).not.toHaveBeenCalled();
});

test('backoff grows, has jitter and is capped', () => {
  expect(backoffDelay(0, 0)).toBe(250);
  expect(backoffDelay(0, 1)).toBe(500);
  expect(backoffDelay(3, 0.5)).toBe(3000);
  expect(backoffDelay(50, 1)).toBe(15_000);
});
