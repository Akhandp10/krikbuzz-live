import {
  bucketOf,
  createMatch,
  openSlots,
  type Ball,
  type BallFacts,
  type MatchState,
  type SideMessage,
  type Team,
} from '@krikbuzz/shared';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import { summaryTemplate } from '../ai/summary.js';
import type { Db } from '../db/client.js';
import { balls, inningsSummaries, matches } from '../db/schema.js';
import { ballToRow } from '../matches/balls.js';
import { settlePredictions } from '../predictions/scoring.js';
import { advance } from './advance.js';
import type { Rng } from './rng.js';

export type BowlResult =
  | {
      kind: 'bowled';
      ball: Ball;
      facts: BallFacts;
      state: MatchState;
      /** To broadcast after the ball. */
      messages: SideMessage[];
      /** True if the match does not loop and has ended. */
      finished: boolean;
    }
  /** Someone else may be the simulator now. Nothing was written. */
  | { kind: 'lease-lost' }
  /** Paused or finished. The lease has been given up. */
  | { kind: 'stopped' };

export const leaseUntil = (ttlMs: number) => sql`clock_timestamp() + ${ttlMs} * interval '1 millisecond'`;

/**
 * Bowls exactly one ball in ONE transaction. The match row lock makes every
 * writer take turns: two simulators, or a prediction racing the first ball of
 * an over. The caller broadcasts only after this returns, i.e. after commit.
 */
export function bowlNextBall(
  db: Db,
  opts: { matchId: string; owner: string; leaseTtlMs: number; rng: Rng },
): Promise<BowlResult> {
  const thisMatch = eq(matches.id, opts.matchId);
  return db.transaction(async (tx) => {
    // clock_timestamp(), not now(): now() is frozen at the start of the transaction,
    // which could be long before we got the lock.
    const [match] = await tx
      .select({
        ...getTableColumns(matches),
        leaseValid: sql<boolean>`coalesce(${matches.leaseExpiresAt} > clock_timestamp(), false)`,
      })
      .from(matches)
      .where(thisMatch)
      .for('update');

    if (!match || match.leaseOwner !== opts.owner || !match.leaseValid) return { kind: 'lease-lost' };
    if (match.simStatus !== 'running') {
      await tx.update(matches).set({ leaseOwner: null, leaseExpiresAt: null }).where(thisMatch);
      return { kind: 'stopped' };
    }

    // The previous run ended (or none was ever played), so this ball opens a new
    // one. There is no pause, and seq simply carries on.
    let state = match.engineState as MatchState | null;
    let runNo = match.currentRun;
    if (!state || state.result) {
      if (state) runNo += 1;
      state = createMatch(match.teams as [Team, Team], match.oversPerInnings, opts.rng() < 0.5 ? 0 : 1);
    }

    const seq = match.lastSeq + 1;
    const next = advance(state, { matchId: match.id, runNo, seq, ts: Date.now() }, opts.rng);
    const facts = next.state.lastBall!;
    const finished = next.state.result !== null && !match.loops;

    await tx.insert(balls).values(ballToRow(next.ball, state));
    await settlePredictions(tx, next.ball, facts);
    if (facts.inningsEnded) {
      const { innings } = facts;
      await tx
        .insert(inningsSummaries)
        .values({ matchId: match.id, runNo, innings, ...summaryTemplate(next.state, innings), source: 'template' });
    }
    await tx
      .update(matches)
      .set({
        engineState: next.state,
        currentRun: runNo,
        lastSeq: seq,
        status: finished ? 'completed' : 'live',
        simStatus: finished ? 'idle' : 'running',
        // The simulator also renews on a timer; doing it here costs nothing extra.
        leaseOwner: finished ? null : opts.owner,
        leaseExpiresAt: finished ? null : leaseUntil(opts.leaseTtlMs),
      })
      .where(thisMatch);

    const position = { oversPerInnings: match.oversPerInnings, loops: match.loops };
    const before = openSlots({ ...position, state, runNo });
    const open = openSlots({ ...position, state: next.state, runNo });
    const messages: SideMessage[] = [];
    if (facts.overEnded) {
      const { innings, over } = facts;
      const runs = facts.overRuns;
      messages.push({
        type: 'over_result', matchId: match.id, ballSeq: seq, runNo, innings, over, runs, bucket: bucketOf(runs),
      });
    }
    if (JSON.stringify(before) !== JSON.stringify(open)) {
      messages.push({ type: 'prediction_window', matchId: match.id, ballSeq: seq, open });
    }
    return { kind: 'bowled', ball: next.ball, facts, state: next.state, messages, finished };
  });
}
