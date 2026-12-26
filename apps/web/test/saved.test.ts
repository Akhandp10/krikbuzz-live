import { expect, test } from 'vitest';
import type { MatchDetails } from '../src/api.js';
import { loadMatch, savedTime, saveMatch } from '../src/offline/saved.js';

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}
const details = (id: string, played = true) =>
  ({ match: { id }, scoreboard: played ? { runs: 7 } : null, scorecard: [], latestSeq: 1 }) as unknown as MatchDetails;

test('saves with the time and loads per match', () => {
  const storage = memory();
  saveMatch(details('demo'), storage, 1234);
  expect(loadMatch('demo', storage)).toEqual({ savedAt: 1234, details: details('demo') });
  expect(loadMatch('other', storage)).toBeNull();
});

test('does not replace a scorecard by a match that has none, and survives damaged or full storage', () => {
  const storage = memory();
  saveMatch(details('demo', false), storage);
  expect(storage.data.size).toBe(0);
  for (const damaged of ['{oops', '7', '{}', 'null']) {
    expect(loadMatch('demo', { getItem: () => damaged })).toBeNull();
  }
  const full = { setItem: () => { throw new Error('QuotaExceededError'); } };
  expect(() => saveMatch(details('demo'), full)).not.toThrow();
});

test('the time carries a date unless it is from today', () => {
  const now = new Date(2026, 11, 27, 18, 0);
  expect(savedTime(new Date(2026, 11, 27, 14, 5).getTime(), now)).toMatch(/^0?2:05|^14:05/);
  expect(savedTime(new Date(2026, 11, 26, 14, 5).getTime(), now)).toMatch(/26.*[:.]05/);
});
