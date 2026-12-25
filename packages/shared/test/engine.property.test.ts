import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  currentInnings,
  InvalidDelivery,
  totalExtras,
  type Delivery,
  type Innings,
  type MatchState,
} from '../src/index.js';
import { bowl, newMatch } from './fixtures.js';

const extras = fc.oneof(
  { weight: 7, arbitrary: fc.constant({ extrasType: null, extrasRuns: 0 } as const) },
  { weight: 1, arbitrary: fc.record({ extrasType: fc.constant('wide' as const), extrasRuns: fc.integer({ min: 1, max: 5 }) }) },
  { weight: 1, arbitrary: fc.constant({ extrasType: 'noball', extrasRuns: 1 } as const) },
  { weight: 1, arbitrary: fc.record({ extrasType: fc.constantFrom('bye' as const, 'legbye' as const), extrasRuns: fc.integer({ min: 1, max: 4 }) }) },
);
const ball = fc.record({
  runsBat: fc.integer({ min: 0, max: 6 }),
  extras,
  wicket: fc.option(
    fc.record({
      type: fc.constantFrom('bowled' as const, 'caught' as const, 'lbw' as const, 'stumped' as const, 'runout' as const),
      striker: fc.boolean(),
    }),
    { freq: 6 },
  ),
});

function checkInnings(inn: Innings, overs: number) {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const x = inn.extras;
  expect(inn.runs).toBe(sum(inn.batting.map((b) => b.runs)) + totalExtras(inn));
  expect(inn.runs).toBe(sum(inn.bowling.map((b) => b.runs)) + x.byes + x.legByes);
  expect(inn.legalBalls).toBe(sum(inn.bowling.map((b) => b.legalBalls)));
  expect(inn.wickets).toBeLessThanOrEqual(10);
  expect(inn.wickets).toBe(inn.batting.filter((b) => b.dismissal).length);
  expect(inn.fallOfWickets).toHaveLength(inn.wickets);
  expect(inn.legalBalls).toBeLessThanOrEqual(overs * 6);
  expect(inn.striker).not.toBe(inn.nonStriker);
  for (const b of inn.bowling) expect(b.legalBalls).toBeLessThanOrEqual(Math.ceil(overs / 5) * 6);
}

test('totals always add up over thousands of random balls', async () => {
  let applied = 0;
  await fc.assert(
    fc.property(fc.array(ball, { minLength: 100, maxLength: 260 }), fc.integer({ min: 5, max: 20 }), (balls, overs) => {
      let state: MatchState = newMatch(overs);
      const legalPerOver = new Map<string, number>();
      for (const b of balls) {
        if (state.result) break;
        const inn = currentInnings(state);
        const delivery: Partial<Delivery> = {
          ...b.extras,
          runsBat: b.extras.extrasType === null || b.extras.extrasType === 'noball' ? b.runsBat : 0,
          wicket: b.wicket && {
            type: b.wicket.type,
            playerOut: b.wicket.striker ? inn.striker : inn.nonStriker,
            fielder: null,
          },
        };
        try {
          state = bowl(state, delivery);
        } catch (err) {
          // Random input includes impossible balls. They must be refused, not half applied.
          if (!(err instanceof InvalidDelivery)) throw err;
          continue;
        }
        applied += 1;
        const last = state.lastBall!;
        const key = `${last.innings}/${last.over}`;
        const legal = (legalPerOver.get(key) ?? 0) + (last.legal ? 1 : 0);
        legalPerOver.set(key, legal);
        if (last.overEnded && !last.inningsEnded) expect(legal).toBe(6);
        expect(legal).toBeLessThanOrEqual(6);
      }
      state.innings.forEach((inn) => checkInnings(inn, overs));
    }),
    { numRuns: 200 },
  );
  expect(applied).toBeGreaterThan(5_000);
});
