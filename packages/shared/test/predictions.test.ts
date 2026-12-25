import { expect, test } from 'vitest';
import { bucketOf, checkSlot, openSlots, pointsFor, type MatchState } from '../src/index.js';
import { bowl, bowlAll, newMatch, out, runs, wide } from './fixtures.js';

const at = (state: MatchState | null, overs = 20, loops = true) => ({ state, runNo: 3, oversPerInnings: overs, loops });
const open = (state: MatchState | null, overs = 20, loops = true) =>
  openSlots(at(state, overs, loops)).map((s) => `${s.runNo}:${s.innings}.${s.over}`);
const reason = (state: MatchState, innings: number, over: number, overs = 20, loops = true) => {
  const check = checkSlot(at(state, overs, loops), innings, over);
  return check.ok ? 'ok' : check.reason;
};
const over = Array(6).fill({});

test('bucket edges', () => {
  expect([0, 5, 6, 10, 11, 36].map(bucketOf)).toEqual(['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
});

test('points: 10 right, 3 next to it, 0 far off', () => {
  expect([pointsFor('0-5', 5), pointsFor('6-10', 5), pointsFor('11+', 5)]).toEqual([10, 3, 0]);
  expect([pointsFor('0-5', 8), pointsFor('6-10', 8), pointsFor('11+', 8)]).toEqual([3, 10, 3]);
  expect([pointsFor('0-5', 11), pointsFor('6-10', 11), pointsFor('11+', 11)]).toEqual([0, 3, 10]);
});

test('before the match only over 1 is open', () => {
  expect(open(null)).toEqual(['3:1.1']);
  expect(open(newMatch())).toEqual(['3:1.1', '3:2.1']);
});

test('the next over stays open through the whole over and locks on its first delivery, even a wide', () => {
  const first = bowl(newMatch());
  expect(open(first)).toEqual(['3:1.2', '3:2.1']);
  const ended = bowlAll(newMatch(), over);
  expect(open(ended)).toEqual(['3:1.2', '3:2.1']);
  expect(open(bowl(ended, wide()))).toEqual(['3:1.3', '3:2.1']);
});

test('in the last over only the next innings is open, and then its first over locks', () => {
  const last = bowl(newMatch(1));
  expect(open(last, 1)).toEqual(['3:2.1']);
  const second = bowlAll(newMatch(1), over);
  expect(open(second, 1)).toEqual(['3:2.1']);
  expect(open(bowl(second), 1)).toEqual([]);
});

test('an innings that ends suddenly leaves over 1 of the next one open', () => {
  let s = newMatch();
  for (let i = 0; i < 10; i++) s = bowl(s, out(s));
  expect(open(s)).toEqual(['3:2.1']);
});

test('after the result only a looping match is open, for its next run', () => {
  const done = bowl(bowlAll(newMatch(1), over), runs(1));
  expect(done.result).not.toBeNull();
  expect(open(done, 1)).toEqual(['4:1.1']);
  expect(open(done, 1, false)).toEqual([]);
  expect(reason(done, 1, 1, 1, false)).toBe('locked');
});

test('past and current overs are locked; overs beyond the open ones are not open', () => {
  const s = bowlAll(newMatch(), [...over, {}]); // Over 2 is being bowled.
  expect([reason(s, 1, 1), reason(s, 1, 2), reason(s, 1, 3)]).toEqual(['locked', 'locked', 'ok']);
  expect([reason(s, 1, 4), reason(s, 2, 1), reason(s, 2, 2)]).toEqual(['not-open', 'ok', 'not-open']);
  const chase = bowl(bowlAll(newMatch(5), Array(30).fill({})));
  expect(reason(chase, 1, 1, 5)).toBe('locked');
  expect(reason(chase, 2, 2, 5)).toBe('ok');
});
