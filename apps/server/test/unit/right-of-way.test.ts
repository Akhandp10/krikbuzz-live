import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RightOfWay } from '../../src/right-of-way.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Teaches it that hashing takes about 400 ms. */
async function learned() {
  const way = new RightOfWay();
  for (let i = 0; i < 6; i++) {
    const p = way.run('hash', () => sleep(400));
    await vi.advanceTimersByTimeAsync(400);
    await p;
  }
  return way;
}
async function startDelay(way: RightOfWay, act: (ms: number) => void = () => {}) {
  const from = Date.now();
  let started = -1;
  void way.run('hash', async () => void (started = Date.now() - from));
  for (let t = 0; t < 3000 && started < 0; t += 10) {
    act(t);
    await vi.advanceTimersByTimeAsync(10);
  }
  return started;
}

test('starts at once if it will be done before the next ball', async () => {
  const way = await learned();
  way.nextBall('demo', Date.now() + 1000);
  expect(await startDelay(way)).toBe(0);
});

test('waits for a ball that is due too soon, and until that ball is saved', async () => {
  const way = await learned();
  way.nextBall('demo', Date.now() + 200);
  const delay = await startDelay(way, (t) => {
    if (t === 200) way.ballStarts('demo');
    if (t === 500) way.nextBall('demo', Date.now() + 2300);
  });
  expect(delay).toBeGreaterThanOrEqual(500);
  expect(delay).toBeLessThan(560);
});

test('never waits for ever, and not at all for a match that has stopped', async () => {
  const way = await learned();
  way.ballStarts('demo'); // Stuck, for example because the database is down.
  expect(await startDelay(way)).toBeLessThan(1600);
  way.matchStops('demo');
  expect(await startDelay(way)).toBe(0);
});
