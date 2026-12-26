import type { MatchDetails } from '../api.js';

export interface SavedMatch {
  savedAt: number;
  details: MatchDetails;
}

/** The number belongs to the shape. Raise it when MatchDetails changes, and old copies are ignored. */
const key = (matchId: string) => `krikbuzz.saved.1.${matchId}`;

/** Keeps the last answer of the server for reading without a network. */
export function saveMatch(details: MatchDetails, storage: Pick<Storage, 'setItem'> = localStorage, now = Date.now()): void {
  if (!details.scoreboard) return; // Nothing has been played, so there is no scorecard.
  try {
    storage.setItem(key(details.match.id), JSON.stringify({ savedAt: now, details } satisfies SavedMatch));
  } catch {
    // Full or blocked storage: then there is simply no offline copy.
  }
}

export function loadMatch(matchId: string, storage: Pick<Storage, 'getItem'> = localStorage): SavedMatch | null {
  try {
    const saved = JSON.parse(storage.getItem(key(matchId)) ?? 'null') as SavedMatch | null;
    return saved && typeof saved.savedAt === 'number' && saved.details.match.id === matchId ? saved : null;
  } catch {
    return null;
  }
}

/** "14:05" for today, with the date for any other day. */
export function savedTime(savedAt: number, now = new Date()): string {
  const at = new Date(savedAt);
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (at.toDateString() === now.toDateString()) return time;
  return `${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`;
}
