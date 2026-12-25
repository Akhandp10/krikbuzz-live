import { applyBall, createMatch, currentInnings, type Ball, type Delivery, type MatchState } from '@krikbuzz/shared';
import { COMETS, METEORS } from '../src/db/seed-data.js';
import { advance } from '../src/sim/advance.js';
import { seededRng } from '../src/sim/rng.js';

/** Konark Comets bat first: Aarush Belwal on strike, Devansh Kotwal at the other end. */
export const newMatch = (overs = 20) => createMatch([COMETS, METEORS], overs, 0);

/** Plays random but repeatable balls. */
export function play(seed: number, stop: (s: MatchState, balls: Ball[]) => boolean, overs = 20) {
  const rng = seededRng(seed);
  let state = newMatch(overs);
  const balls: Ball[] = [];
  while (!state.result && !stop(state, balls)) {
    const next = advance(state, { matchId: 'm', runNo: 1, seq: balls.length + 1, ts: 0 }, rng);
    state = next.state;
    balls.push(next.ball);
  }
  return { state, balls };
}

const BOWLERS = ['Mohit Tanwar', 'Eshan Kidwai', 'Vetri Arasu', 'Chirag Naskar', 'Parth Gohain'];
export function bowl(state: MatchState, d: Partial<Delivery> = {}): MatchState {
  const inn = currentInnings(state);
  const bowler = inn.bowler ?? BOWLERS[Math.floor(inn.legalBalls / 6) % 5]!;
  return applyBall(state, { bowler, runsBat: 0, extrasType: null, extrasRuns: 0, wicket: null, ...d });
}
