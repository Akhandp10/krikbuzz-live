import { applyBall, toScore, type Ball, type MatchState } from '@krikbuzz/shared';
import { commentaryTemplate } from '../ai/commentary-text.js';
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
  const ball: Ball = {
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
  };
  // Built from facts in microseconds, so no ball ever exists without commentary.
  // An LLM may replace it later, outside the ball path.
  return { state: next, ball: { ...ball, commentary: commentaryTemplate(ball), commentarySource: 'template' } };
}
