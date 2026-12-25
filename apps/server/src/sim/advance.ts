import { applyBall, toScore, type Ball, type MatchState } from '@krikbuzz/shared';
import { nextDelivery } from './delivery.js';
import type { Rng } from './rng.js';

/** One step of a match in memory: the new state and the ball that led to it. */
export function advance(
  state: MatchState,
  meta: { matchId: string; runNo: number; seq: number; ts: number },
  rng: Rng,
): { state: MatchState; ball: Ball } {
  const delivery = nextDelivery(state, rng);
  const next = applyBall(state, delivery);
  const facts = next.lastBall!;
  return {
    state: next,
    ball: {
      ...meta,
      innings: facts.innings,
      over: facts.over,
      ballInOver: facts.ballInOver,
      display: facts.display,
      legal: facts.legal,
      freeHit: facts.freeHit,
      batter: facts.batter,
      nonStriker: facts.nonStriker,
      bowler: delivery.bowler,
      runsBat: delivery.runsBat,
      extrasType: delivery.extrasType,
      extrasRuns: delivery.extrasRuns,
      totalRuns: facts.totalRuns,
      wicket: delivery.wicket,
      score: toScore(next),
      commentary: null,
      commentarySource: null,
    },
  };
}
