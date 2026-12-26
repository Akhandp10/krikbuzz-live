import { winChance, type Score } from '@krikbuzz/shared';
import { expect, test } from 'vitest';
import { play } from '../match-fixture.js';

const at = (s: Partial<Score>) =>
  winChance({ innings: 2, runs: 80, wickets: 3, ballsLeft: 60, target: 160, result: null, ...s }, 20);

test('is only certain once the match is decided', () => {
  expect(at({ runs: 160, result: 'A won by 7 wickets' })).toBe(100);
  expect(at({ runs: 150, ballsLeft: 0, result: 'B won by 9 runs' })).toBe(0);
  expect(at({ runs: 159, ballsLeft: 0, result: 'Match tied' })).toBe(50);
  expect(at({ runs: 159, wickets: 0 })).toBe(99);
  expect(at({ runs: 10, ballsLeft: 6, wickets: 9 })).toBe(1);
});

test('moves the right way: runs help, wickets and a higher target hurt', () => {
  expect(at({ runs: 90 })).toBeGreaterThan(at({}));
  expect(at({ wickets: 8 })).toBeLessThan(at({}));
  expect(at({ target: 180 })).toBeLessThan(at({}));
  const first = { innings: 1, target: null } as const;
  expect(at({ ...first, runs: 110 })).toBeGreaterThan(at({ ...first, runs: 70 }));
  expect(at({ ...first, wickets: 9 })).toBeLessThan(at({ ...first, wickets: 2 }));
});

test('an innings starts about even', () => {
  const start = at({ innings: 1, target: null, runs: 0, wickets: 0, ballsLeft: 120 });
  expect(start).toBeGreaterThanOrEqual(48);
  expect(start).toBeLessThanOrEqual(52);
});

test('is honest: on matches it was not fitted on, "70 %" comes true about 70 % of the time', () => {
  const bins = Array.from({ length: 5 }, () => ({ said: 0, won: 0, n: 0 }));
  for (let seed = 50_000; seed < 50_350; seed++) {
    const { state, balls } = play(seed, () => false);
    if (state.result?.type !== 'win') continue;
    const winner = state.teams[state.result.winner].short;
    balls.forEach((b, i) => {
      if (i % 24 !== 11 || b.score.result) return;
      const chance = winChance(b.score, 20);
      const bin = bins[Math.min(4, Math.floor(chance / 20))]!;
      bin.said += chance;
      bin.won += b.score.battingTeam === winner ? 100 : 0;
      bin.n += 1;
    });
  }
  for (const bin of bins) {
    expect(bin.n).toBeGreaterThan(100);
    expect(Math.abs(bin.said - bin.won) / bin.n).toBeLessThan(9);
  }
}, 30_000);
