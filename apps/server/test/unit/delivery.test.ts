import { Ball, createMatch, type MatchState } from '@krikbuzz/shared';
import { expect, test } from 'vitest';
import { COMETS, FALCONS, KITES, METEORS } from '../../src/db/seed-data.js';
import { advance } from '../../src/sim/advance.js';
import { seededRng } from '../../src/sim/rng.js';

function playMatch(seed: number, overs = 20) {
  const rng = seededRng(seed);
  let state: MatchState = createMatch([COMETS, METEORS], overs, 0);
  const balls: Ball[] = [];
  while (!state.result) {
    const next = advance(state, { matchId: 'm', runNo: 1, seq: balls.length + 1, ts: 0 }, rng);
    state = next.state;
    balls.push(next.ball);
  }
  return { state, balls };
}

test('the same seed gives the same match', () => {
  expect(playMatch(7)).toEqual(playMatch(7));
  expect(playMatch(7).balls).not.toEqual(playMatch(8).balls);
});

test('300 full matches finish legally with believable T20 scores', () => {
  const matches = Array.from({ length: 300 }, (_, i) => playMatch(i));
  const firstInnings = matches.map((m) => m.state.innings[0]!);
  const average = (pick: (i: (typeof firstInnings)[0]) => number) =>
    firstInnings.reduce((sum, i) => sum + pick(i), 0) / firstInnings.length;
  expect(average((i) => i.runs)).toBeGreaterThan(135);
  expect(average((i) => i.runs)).toBeLessThan(190);
  expect(average((i) => i.wickets)).toBeGreaterThan(4);
  expect(average((i) => i.wickets)).toBeLessThan(9);
  const chasesWon = matches.filter((m) => m.state.result?.type === 'win' && m.state.result.by === 'wickets');
  expect(chasesWon.length / matches.length).toBeGreaterThan(0.25);
  expect(chasesWon.length / matches.length).toBeLessThan(0.75);
}, 30_000); // About 70,000 balls: pure CPU work, slow on a busy machine.

test('short matches never run out of bowlers', () => {
  for (const overs of [1, 2, 5, 7, 10]) for (let i = 0; i < 40; i++) playMatch(i, overs);
});

test('every ball matches the shared schema', () => {
  for (const ball of playMatch(3).balls) Ball.strict().parse(ball);
});

test('all fictional players have unique names', () => {
  const names = [COMETS, METEORS, KITES, FALCONS].flatMap((t) => t.players.map((p) => p.name));
  expect(new Set(names).size).toBe(44);
});
