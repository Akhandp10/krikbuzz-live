import { z } from 'zod';
import {
  BALLS_PER_OVER,
  currentInnings,
  describeResult,
  formatOvers,
  formatRate,
  totalExtras,
  type BatterCard,
  type Innings,
  type MatchState,
} from './engine.js';

/** A `since` query value. Digits only, so "abc", "-1" and "1.5" are refused rather than guessed at. */
export const SinceParam = z
  .string()
  .regex(/^\d{1,15}$/, 'must be a non-negative integer')
  .transform(Number);

export const SimulateInput = z.object({
  action: z.enum(['start', 'pause', 'resume']).default('start'),
});

const BatterLine = z.object({ name: z.string(), runs: z.number(), balls: z.number() });

/** The compact scoreboard sent with every ball. Rates are preformatted: clients only display. */
export const Score = z.object({
  innings: z.number().int(),
  battingTeam: z.string(),
  bowlingTeam: z.string(),
  runs: z.number().int(),
  wickets: z.number().int(),
  overs: z.string(),
  runRate: z.string(),
  target: z.number().int().nullable(),
  runsNeeded: z.number().int().nullable(),
  ballsLeft: z.number().int(),
  requiredRate: z.string().nullable(),
  striker: BatterLine,
  nonStriker: BatterLine,
  bowler: z
    .object({ name: z.string(), overs: z.string(), runs: z.number(), wickets: z.number() })
    .nullable(),
  thisOver: z.array(z.string()),
  freeHit: z.boolean(),
  inningsEnded: z.boolean(),
  result: z.string().nullable(),
});
export type Score = z.infer<typeof Score>;

export const Ball = z.object({
  seq: z.number().int().positive(),
  matchId: z.string(),
  runNo: z.number().int(),
  innings: z.number().int(),
  over: z.number().int().positive(),
  ballInOver: z.number().int().min(1).max(6),
  display: z.string(),
  legal: z.boolean(),
  freeHit: z.boolean(),
  batter: z.string(),
  nonStriker: z.string(),
  bowler: z.string(),
  runsBat: z.number().int(),
  extrasType: z.enum(['wide', 'noball', 'bye', 'legbye']).nullable(),
  extrasRuns: z.number().int(),
  totalRuns: z.number().int(),
  wicket: z
    .object({
      type: z.enum(['bowled', 'caught', 'lbw', 'stumped', 'runout']),
      playerOut: z.string(),
      fielder: z.string().nullable(),
    })
    .nullable(),
  score: Score,
  commentary: z.string().nullable(),
  commentarySource: z.enum(['ai', 'template']).nullable(),
  /** Server time in ms: when it was published live, or when it was stored if read from the database. */
  ts: z.number(),
});
export type Ball = z.infer<typeof Ball>;

export const MatchSummary = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(['upcoming', 'live', 'completed']),
  teams: z.array(z.object({ name: z.string(), short: z.string() })),
  oversPerInnings: z.number().int(),
  currentRun: z.number().int(),
  lastSeq: z.number().int(),
  startsAt: z.string().nullable(),
  score: Score.nullable(),
});
export type MatchSummary = z.infer<typeof MatchSummary>;

/**
 * The scoreboard for the innings of the newest ball. When an innings has just
 * ended the engine has already opened the next one, but viewers should still see
 * the final score until its first ball.
 */
export function toScore(state: MatchState): Score {
  const inn = state.lastBall ? state.innings[state.lastBall.innings - 1]! : currentInnings(state);
  const line = (name: string) => {
    const b = inn.batting.find((x) => x.name === name)!;
    return { name, runs: b.runs, balls: b.balls };
  };
  const bowler = inn.bowling.find((b) => b.name === (inn.bowler ?? inn.previousBowler));
  const ballsLeft = state.oversPerInnings * BALLS_PER_OVER - inn.legalBalls;
  const runsNeeded = inn.target === null ? null : Math.max(0, inn.target - inn.runs);
  return {
    innings: inn.number,
    battingTeam: state.teams[inn.battingTeam].short,
    bowlingTeam: state.teams[inn.battingTeam === 0 ? 1 : 0].short,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: formatOvers(inn.legalBalls),
    runRate: formatRate(inn.runs, inn.legalBalls),
    target: inn.target,
    runsNeeded,
    ballsLeft,
    requiredRate: runsNeeded === null || ballsLeft === 0 ? null : formatRate(runsNeeded, ballsLeft),
    striker: line(inn.striker),
    nonStriker: line(inn.nonStriker),
    bowler: bowler
      ? { name: bowler.name, overs: formatOvers(bowler.legalBalls), runs: bowler.runs, wickets: bowler.wickets }
      : null,
    thisOver: inn.thisOver,
    freeHit: inn.freeHit,
    inningsEnded: inn.complete,
    result: describeResult(state),
  };
}

function describeDismissal(d: BatterCard['dismissal']): string {
  if (!d) return 'not out';
  switch (d.type) {
    case 'bowled':
      return `b ${d.bowler}`;
    case 'lbw':
      return `lbw b ${d.bowler}`;
    case 'caught':
      return d.fielder === d.bowler ? `c & b ${d.bowler}` : `c ${d.fielder ?? 'sub'} b ${d.bowler}`;
    case 'stumped':
      return `st ${d.fielder ?? 'keeper'} b ${d.bowler}`;
    case 'runout':
      return d.fielder ? `run out (${d.fielder})` : 'run out';
  }
}

export function toScorecard(state: MatchState) {
  return state.innings.map((inn: Innings) => ({
    innings: inn.number,
    team: state.teams[inn.battingTeam].name,
    short: state.teams[inn.battingTeam].short,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: formatOvers(inn.legalBalls),
    runRate: formatRate(inn.runs, inn.legalBalls),
    target: inn.target,
    complete: inn.complete,
    extras: { ...inn.extras, total: totalExtras(inn) },
    partnership: inn.partnership,
    batting: inn.batting.map((b) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.balls === 0 ? '0.00' : ((b.runs * 100) / b.balls).toFixed(2),
      out: b.dismissal !== null,
      howOut: describeDismissal(b.dismissal),
    })),
    bowling: inn.bowling.map((b) => ({
      name: b.name,
      overs: formatOvers(b.legalBalls),
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wickets,
      economy: formatRate(b.runs, b.legalBalls),
      wides: b.wides,
      noBalls: b.noBalls,
    })),
    fallOfWickets: inn.fallOfWickets,
  }));
}
export type Scorecard = ReturnType<typeof toScorecard>;
