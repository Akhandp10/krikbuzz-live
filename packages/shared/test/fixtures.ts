import { applyBall, createMatch, currentInnings, type Delivery, type MatchState, type Team } from '../src/index.js';

const team = (prefix: string): Team => ({
  name: `Team ${prefix}`,
  short: prefix,
  players: Array.from({ length: 11 }, (_, i) => ({ name: `${prefix}${i + 1}`, role: 'ar' as const })),
});

/** Team A bats first: A1 on strike with A2. Team B bowls. */
export const newMatch = (overs = 20) => createMatch([team('A'), team('B')], overs, 0);

/** Bowls with whoever is legal, so a test only states what it is about. */
export function bowl(state: MatchState, d: Partial<Delivery> = {}): MatchState {
  const inn = currentInnings(state);
  const over = Math.floor(inn.legalBalls / 6);
  const side = inn.battingTeam === 0 ? 'B' : 'A';
  return applyBall(state, {
    bowler: inn.bowler ?? `${side}${11 - (over % 5)}`,
    runsBat: 0,
    extrasType: null,
    extrasRuns: 0,
    wicket: null,
    ...d,
  });
}

export const bowlAll = (state: MatchState, deliveries: Partial<Delivery>[]) => deliveries.reduce(bowl, state);
export const wide = (extrasRuns = 1): Partial<Delivery> => ({ extrasType: 'wide', extrasRuns });
export const noBall = (runsBat = 0): Partial<Delivery> => ({ extrasType: 'noball', extrasRuns: 1, runsBat });
export const runs = (runsBat: number): Partial<Delivery> => ({ runsBat });

export function out(state: MatchState, type: 'bowled' | 'caught' | 'lbw' | 'stumped' = 'bowled'): Partial<Delivery> {
  return { wicket: { type, playerOut: currentInnings(state).striker, fielder: null } };
}
