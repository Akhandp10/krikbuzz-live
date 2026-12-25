import type { Ball } from '@krikbuzz/shared';
import { expect, test } from 'vitest';
import { ballKind, groupByOver, mark, outcome } from '../src/describe.js';

const ball = (over: Partial<Ball>) =>
  ({
    seq: 1, runNo: 1, innings: 1, over: 1, bowler: 'Zed', runsBat: 0, extrasType: null, extrasRuns: 0, totalRuns: 0,
    wicket: null, score: { battingTeam: 'KCO' }, ...over,
  }) as Ball;

test.each<[string, string, string, Partial<Ball>]>([
  ['No run', '0', 'dot', {}],
  ['1 run', '1', 'runs', { runsBat: 1, totalRuns: 1 }],
  ['Four', '4', 'four', { runsBat: 4, totalRuns: 4 }],
  ['Six', '6', 'six', { runsBat: 6, totalRuns: 6 }],
  ['Wide', 'wd', 'extra', { extrasType: 'wide', extrasRuns: 1, totalRuns: 1 }],
  ['Wide, 5 runs in all', '5wd', 'extra', { extrasType: 'wide', extrasRuns: 5, totalRuns: 5 }],
  ['No-ball, six', '6nb', 'six', { extrasType: 'noball', extrasRuns: 1, runsBat: 6, totalRuns: 7 }],
  ['1 leg bye', '1lb', 'extra', { extrasType: 'legbye', extrasRuns: 1, totalRuns: 1 }],
  ['Wicket! Ann caught by Bo', 'W', 'wicket', { wicket: { type: 'caught', playerOut: 'Ann', fielder: 'Bo' } }],
  ['Wicket! Ann caught and bowled', 'W', 'wicket', { wicket: { type: 'caught', playerOut: 'Ann', fielder: 'Zed' } }],
  ['Wicket! Ann run out by Bo, 1 run', 'W', 'wicket', { runsBat: 1, wicket: { type: 'runout', playerOut: 'Ann', fielder: 'Bo' } }],
])('%s', (text, short, kind, facts) => {
  const b = ball(facts);
  expect([outcome(b), mark(b), ballKind(b)]).toEqual([text, short, kind]);
});

test('overs are newest first, and the same over in the next run is a separate group', () => {
  const groups = groupByOver([
    ball({ seq: 1, totalRuns: 4 }),
    ball({ seq: 2, totalRuns: 1 }),
    ball({ seq: 3, runNo: 2 }),
  ]);
  expect(groups.map((g) => [g.runNo, g.runs, g.balls.map((b) => b.seq)])).toEqual([
    [2, 0, [3]],
    [1, 5, [2, 1]],
  ]);
});
