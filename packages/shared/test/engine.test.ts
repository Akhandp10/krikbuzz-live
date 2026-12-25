import { describe, expect, test } from 'vitest';
import {
  createMatch,
  currentInnings,
  describeResult,
  formatOvers,
  formatRate,
  InvalidDelivery,
  totalExtras,
} from '../src/index.js';
import { bowl, bowlAll, newMatch, noBall, out, runs, wide } from './fixtures.js';

const batter = (s: ReturnType<typeof newMatch>, name: string, innings = 0) =>
  s.innings[innings]!.batting.find((b) => b.name === name)!;

describe('formatting', () => {
  test('overs and run rate, including no legal balls', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(20)).toBe('3.2');
    expect(formatRate(5, 0)).toBe('0.00');
    expect(formatRate(45, 30)).toBe('9.00');
  });
});

describe('over numbering', () => {
  test('the second legal ball of over 4 is over 4, ball 2, shown as 3.2', () => {
    const s = bowlAll(newMatch(), Array(20).fill({}));
    expect(s.lastBall).toMatchObject({ over: 4, ballInOver: 2, display: '3.2' });
  });

  test('a wide has the number of the ball still to be bowled', () => {
    const s = bowlAll(newMatch(), [{}, wide()]);
    expect(s.lastBall).toMatchObject({ display: '0.2', legal: false });
    expect(bowl(s).lastBall).toMatchObject({ display: '0.2', legal: true });
  });

  test('extras lengthen the over; the sixth legal ball ends it', () => {
    const s = bowlAll(newMatch(), [wide(), noBall(), {}, {}, {}, {}, {}]);
    expect(s.lastBall!.overEnded).toBe(false);
    const done = bowl(s);
    expect(done.lastBall).toMatchObject({ overEnded: true, overRuns: 2, over: 1 });
    expect(bowl(done).lastBall).toMatchObject({ over: 2, ballInOver: 1, overRuns: 0 });
  });
});

describe('strike', () => {
  const strikerAfter = (d: object) => currentInnings(bowl(newMatch(), d)).striker;
  test.each([
    ['dot', {}, 'A1'],
    ['single', runs(1), 'A2'],
    ['two', runs(2), 'A1'],
    ['three', runs(3), 'A2'],
    ['four', runs(4), 'A1'],
    ['six', runs(6), 'A1'],
    ['plain wide', wide(), 'A1'],
    ['wide plus one run', wide(2), 'A2'],
    ['wide to the boundary', wide(5), 'A1'],
    ['plain no-ball', noBall(), 'A1'],
    ['no-ball plus a single', noBall(1), 'A2'],
    ['one bye', { extrasType: 'bye', extrasRuns: 1 }, 'A2'],
    ['two leg byes', { extrasType: 'legbye', extrasRuns: 2 }, 'A1'],
  ])('%s', (_name, delivery, striker) => expect(strikerAfter(delivery)).toBe(striker));

  test('changes at the end of the over, and a last-ball single keeps the strike', () => {
    expect(currentInnings(bowlAll(newMatch(), Array(6).fill({}))).striker).toBe('A2');
    expect(currentInnings(bowlAll(newMatch(), [...Array(5).fill({}), runs(1)])).striker).toBe('A1');
  });
});

describe('who gets charged', () => {
  test('wides: team and bowler, not a ball faced', () => {
    const s = bowl(newMatch(), wide(3));
    const inn = currentInnings(s);
    expect(inn).toMatchObject({ runs: 3, legalBalls: 0, extras: { wides: 3 } });
    expect(batter(s, 'A1')).toMatchObject({ runs: 0, balls: 0 });
    expect(inn.bowling[0]).toMatchObject({ runs: 3, wides: 3, legalBalls: 0 });
  });

  test('no-ball: a ball faced, bat runs to the batter, all runs to the bowler', () => {
    const s = bowl(newMatch(), noBall(4));
    const inn = currentInnings(s);
    expect(inn).toMatchObject({ runs: 5, legalBalls: 0, extras: { noBalls: 1 } });
    expect(batter(s, 'A1')).toMatchObject({ runs: 4, balls: 1, fours: 1 });
    expect(inn.bowling[0]).toMatchObject({ runs: 5, legalBalls: 0 });
  });

  test('byes and leg byes: team only, but a ball faced', () => {
    const s = bowlAll(newMatch(), [
      { extrasType: 'bye', extrasRuns: 4 },
      { extrasType: 'legbye', extrasRuns: 2 },
    ]);
    const inn = currentInnings(s);
    expect(inn.runs).toBe(6);
    expect(totalExtras(inn)).toBe(6);
    expect(batter(s, 'A1')).toMatchObject({ runs: 0, balls: 2, fours: 0 });
    expect(inn.bowling[0]).toMatchObject({ runs: 0, legalBalls: 2 });
  });

  test('a maiden survives byes but not a wide', () => {
    const byes = bowlAll(newMatch(), [{ extrasType: 'bye', extrasRuns: 2 }, ...Array(5).fill({})]);
    expect(currentInnings(byes).bowling[0]!.maidens).toBe(1);
    const wides = bowlAll(newMatch(), [wide(), ...Array(6).fill({})]);
    expect(currentInnings(wides).bowling[0]!.maidens).toBe(0);
  });
});

describe('wickets', () => {
  test('credited to the bowler, next batter takes strike, partnership restarts', () => {
    let s = bowlAll(newMatch(), [runs(4), runs(2)]);
    s = bowl(s, out(s));
    const inn = currentInnings(s);
    expect(inn).toMatchObject({ wickets: 1, striker: 'A3', nonStriker: 'A2', partnership: { runs: 0, balls: 0 } });
    expect(inn.bowling[0]!.wickets).toBe(1);
    expect(inn.fallOfWickets).toEqual([{ wicket: 1, runs: 6, overs: '0.3', player: 'A1' }]);
  });

  test('a run-out counts completed runs, is not credited to the bowler, and can be the non-striker', () => {
    const s = bowl(newMatch(), { runsBat: 1, wicket: { type: 'runout', playerOut: 'A2', fielder: 'B4' } });
    const inn = currentInnings(s);
    expect(inn).toMatchObject({ runs: 1, wickets: 1, striker: 'A3', nonStriker: 'A1' });
    expect(inn.bowling[0]!.wickets).toBe(0);
    expect(batter(s, 'A2').dismissal).toMatchObject({ type: 'runout', fielder: 'B4' });
  });

  test('stumped off a wide counts the wide and the wicket', () => {
    const s = newMatch();
    const inn = currentInnings(bowl(s, { ...wide(), ...out(s, 'stumped') }));
    expect(inn).toMatchObject({ runs: 1, wickets: 1, legalBalls: 0 });
  });

  test('impossible dismissals are rejected', () => {
    const s = newMatch();
    for (const type of ['bowled', 'caught', 'lbw', 'stumped'] as const) {
      expect(() => bowl(s, { ...noBall(), ...out(s, type) })).toThrow(InvalidDelivery);
    }
    expect(() => bowl(s, { ...wide(), ...out(s, 'bowled') })).toThrow(InvalidDelivery);
    expect(() => bowl(s, { ...runs(1), ...out(s, 'caught') })).toThrow(InvalidDelivery);
    expect(() => bowl(s, { wicket: { type: 'bowled', playerOut: 'A2', fielder: null } })).toThrow(InvalidDelivery);
  });
});

describe('free hit', () => {
  test('protects like a no-ball, carries over a wide, and ends with a legal ball', () => {
    let s = bowl(newMatch(), noBall());
    expect(currentInnings(s).freeHit).toBe(true);
    s = bowl(s, wide());
    expect(currentInnings(s).freeHit).toBe(true);
    expect(() => bowl(s, out(s, 'caught'))).toThrow(InvalidDelivery);

    const runOut = bowl(s, { wicket: { type: 'runout', playerOut: 'A1', fielder: null } });
    expect(currentInnings(runOut).wickets).toBe(1);
    expect(runOut.lastBall!.freeHit).toBe(true);
    expect(currentInnings(runOut).freeHit).toBe(false);
    expect(currentInnings(bowl(runOut, out(runOut))).wickets).toBe(2);
  });
});

describe('bowling limits', () => {
  test('no change mid-over, no two overs in a row, at most a fifth of the overs', () => {
    let s = bowl(newMatch(5), { bowler: 'B11' });
    expect(() => bowl(s, { bowler: 'B10' })).toThrow(/during an over/);
    s = bowlAll(s, Array(5).fill({}));
    expect(() => bowl(s, { bowler: 'B11' })).toThrow(/in a row/);
    s = bowlAll(s, [{ bowler: 'B10' }, ...Array(5).fill({})]);
    expect(() => bowl(s, { bowler: 'B11' })).toThrow(/no overs left/);
    expect(() => bowl(s, { bowler: 'A5' })).toThrow(/fielding team/);
  });
});

describe('innings and result', () => {
  const allOut = (s: ReturnType<typeof newMatch>) => {
    for (let i = 0; i < 10; i++) s = bowl(s, out(s));
    return s;
  };

  test('ten wickets end the innings mid-over and set the target', () => {
    const s = allOut(bowl(newMatch(), runs(6)));
    expect(s.innings[0]).toMatchObject({ wickets: 10, complete: true, legalBalls: 11 });
    expect(s.lastBall).toMatchObject({ innings: 1, inningsEnded: true, overEnded: true, over: 2 });
    expect(currentInnings(s)).toMatchObject({ number: 2, battingTeam: 1, target: 7, runs: 0 });
  });

  test('overs completed end the innings', () => {
    const s = bowlAll(newMatch(1), Array(6).fill(runs(1)));
    expect(s.innings).toHaveLength(2);
    expect(currentInnings(s).target).toBe(7);
  });

  test('the chase ends the moment the target is reached, even on a wide', () => {
    let s = bowlAll(newMatch(1), [runs(4), ...Array(5).fill({})]);
    s = bowlAll(s, [runs(4), wide()]);
    expect(s.result).toEqual({ type: 'win', winner: 1, by: 'wickets', margin: 10 });
    expect(s.lastBall).toMatchObject({ overEnded: true, inningsEnded: true, overRuns: 5 });
    expect(describeResult(s)).toBe('Team B won by 10 wickets');
    expect(() => bowl(s)).toThrow(/match is over/);
  });

  test('win by one run, and a tie', () => {
    const first = bowlAll(newMatch(1), [runs(2), ...Array(5).fill({})]);
    const lost = bowlAll(first, [runs(1), ...Array(5).fill({})]);
    expect(describeResult(lost)).toBe('Team A won by 1 run');
    const tied = bowlAll(first, [runs(2), ...Array(5).fill({})]);
    expect(describeResult(tied)).toBe('Match tied');
  });
});

test('the input state is never changed', () => {
  const s = bowl(newMatch(), runs(1));
  const before = structuredClone(s);
  bowl(s, out(s));
  expect(s).toEqual(before);
});

test('impossible run combinations are rejected', () => {
  for (const bad of [
    { runsBat: 7 },
    { runsBat: 1.5 },
    { extrasRuns: 1 },
    { extrasType: 'wide' as const, extrasRuns: 0 },
    { extrasType: 'bye' as const, extrasRuns: 1, runsBat: 1 },
    { extrasType: 'noball' as const, extrasRuns: 2 },
  ]) {
    expect(() => bowl(newMatch(), bad)).toThrow(InvalidDelivery);
  }
});

test('duplicate player names are refused, since names identify players', () => {
  const { teams } = newMatch();
  expect(() => createMatch([teams[0], teams[0]], 20, 0)).toThrow();
});
