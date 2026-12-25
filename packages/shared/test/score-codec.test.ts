import { expect, test } from 'vitest';
import { packScore, toScore, unpackScore, type MatchState } from '../src/index.js';
import { bowl, newMatch, noBall, out, runs, wide } from './fixtures.js';

test('every score survives packing unchanged, through whole matches with every kind of ball', () => {
  const sizes: number[] = [];
  let seed = 7;
  const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  for (let game = 0; game < 60; game++) {
    let state: MatchState = newMatch(1 + random(20));
    while (!state.result) {
      const kinds = [{}, runs(1), runs(2), runs(4), runs(6), wide(), wide(5), noBall(), noBall(6), { extrasType: 'legbye' as const, extrasRuns: 1 }];
      const free = state.innings.at(-1)!.freeHit;
      state = bowl(state, random(12) === 0 && !free ? out(state) : kinds[random(kinds.length)]);
      const score = toScore(state);
      const packed = packScore(score, state);
      expect(unpackScore(packed, state)).toEqual(score);
      sizes.push(packed.length);
    }
  }
  expect(sizes.length).toBeGreaterThan(5000);
  expect(sizes.reduce((a, b) => a + b) / sizes.length).toBeLessThan(70);
});

test('rows from before packing, which hold the whole object, can still be read', () => {
  const state = bowl(newMatch(), runs(4));
  const score = toScore(state);
  expect(unpackScore(JSON.stringify(score), state)).toEqual(score);
});
