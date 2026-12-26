import { BALLS_PER_OVER } from './engine.js';
import type { Score } from './match.js';

/**
 * A simple estimate of who will win, from the scoreboard alone. No AI and no secrets:
 *
 *   1. How many more runs can this side expect? Balls left times runs per ball, less if
 *      few wickets are left, because the side may be all out before the overs are used.
 *   2. Compare that with what is needed: the target, or in the first innings what the
 *      other side can expect in its own full innings.
 *   3. The more balls are left, the more can still happen, so the less certain it is.
 *
 * The three numbers were fitted on simulated matches, and the test checks on others that
 * "70 %" does come true about seven times in ten.
 */
const RUNS_PER_BALL = 1.46;
const BALLS_PER_WICKET = 28;
const SPREAD = 2.3;

type ChanceInput = Pick<Score, 'innings' | 'runs' | 'wickets' | 'ballsLeft' | 'target' | 'result'>;

function expectedRuns(balls: number, wicketsLeft: number): number {
  if (balls === 0 || wicketsLeft === 0) return 0;
  return RUNS_PER_BALL * balls * (1 - Math.exp((-wicketsLeft * BALLS_PER_WICKET) / balls));
}

/** Share of a normal distribution below z (a common approximation, right to four digits). */
function below(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    0.3989423 * Math.exp((-z * z) / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - tail : tail;
}

/** The batting side's chance in whole per cent. 0 or 100 only once the match is decided. */
export function winChance(score: ChanceInput, oversPerInnings: number): number {
  const { runs, target, ballsLeft } = score;
  if (score.result !== null && target !== null) return runs >= target ? 100 : runs === target - 1 ? 50 : 0;

  const wicketsLeft = 10 - score.wickets;
  const more = expectedRuns(wicketsLeft === 0 ? 0 : ballsLeft, wicketsLeft);
  let ahead: number;
  let uncertainBalls = wicketsLeft === 0 ? 0 : ballsLeft;
  if (target === null) {
    const fullInnings = oversPerInnings * BALLS_PER_OVER;
    ahead = runs + more - expectedRuns(fullInnings, 10);
    uncertainBalls += fullInnings;
  } else {
    ahead = more - (target - runs - 0.5);
  }
  const chance = below(ahead / (SPREAD * Math.sqrt(Math.max(1, uncertainBalls))));
  return Math.min(99, Math.max(1, Math.round(chance * 100)));
}
