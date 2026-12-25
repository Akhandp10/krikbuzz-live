import { packScore, unpackScore, type Ball, type ScoreContext, type Team } from '@krikbuzz/shared';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { commentaryTemplate } from '../ai/commentary-text.js';
import { balls, matches } from '../db/schema.js';

export const BALL_PAGE = 500;
const MAX_INT4 = 2_147_483_647;

export const ballToRow = (b: Ball, context: ScoreContext): typeof balls.$inferInsert => ({
  matchId: b.matchId,
  seq: b.seq,
  runNo: b.runNo,
  innings: b.innings,
  over: b.over,
  ballInOver: b.ballInOver,
  legal: b.legal,
  freeHit: b.freeHit,
  batter: b.batter,
  nonStriker: b.nonStriker,
  bowler: b.bowler,
  runsBat: b.runsBat,
  extrasType: b.extrasType,
  extrasRuns: b.extrasRuns,
  totalRuns: b.totalRuns,
  wicketType: b.wicket?.type ?? null,
  playerOut: b.wicket?.playerOut ?? null,
  fielder: b.wicket?.fielder ?? null,
  score: packScore(b.score, context),
  commentary: b.commentarySource === 'template' ? null : b.commentary,
  commentarySource: b.commentarySource,
  createdAt: new Date(b.ts),
});

export function rowToBall(r: typeof balls.$inferSelect, context: ScoreContext): Ball {
  const ball: Ball = {
    seq: r.seq,
    matchId: r.matchId,
    runNo: r.runNo,
    innings: r.innings,
    over: r.over,
    ballInOver: r.ballInOver,
    display: `${r.over - 1}.${r.ballInOver}`,
    legal: r.legal,
    freeHit: r.freeHit,
    batter: r.batter,
    nonStriker: r.nonStriker,
    bowler: r.bowler,
    runsBat: r.runsBat,
    extrasType: r.extrasType,
    extrasRuns: r.extrasRuns,
    totalRuns: r.totalRuns,
    wicket: r.wicketType ? { type: r.wicketType, playerOut: r.playerOut!, fielder: r.fielder } : null,
    score: unpackScore(r.score, context),
    commentary: r.commentary,
    commentarySource: r.commentarySource,
    ts: r.createdAt.getTime(),
  };
  if (ball.commentarySource === 'template') ball.commentary ??= commentaryTemplate(ball);
  return ball;
}

const contexts = new Map<string, ScoreContext>();
/** Line-ups and overs of a match never change, so they are read once. */
export async function scoreContext(db: Db, matchId: string): Promise<ScoreContext> {
  const known = contexts.get(matchId);
  if (known) return known;
  const [row] = await db
    .select({ teams: matches.teams, oversPerInnings: matches.oversPerInnings })
    .from(matches)
    .where(eq(matches.id, matchId));
  if (!row) throw new Error(`no match ${matchId}`);
  const context = { teams: row.teams as [Team, Team], oversPerInnings: row.oversPerInnings };
  contexts.set(matchId, context);
  return context;
}

/** One page of balls after `since`, ascending. An empty page means there are no more. */
export async function readBallsAfter(db: Db, matchId: string, since: number, limit = BALL_PAGE): Promise<Ball[]> {
  const context = await scoreContext(db, matchId);
  const rows = await db
    .select()
    .from(balls)
    .where(and(eq(balls.matchId, matchId), gt(balls.seq, Math.min(since, MAX_INT4))))
    .orderBy(asc(balls.seq))
    .limit(limit);
  return rows.map((r) => rowToBall(r, context));
}

/** The newest `count` balls, ascending. */
export async function readRecentBalls(db: Db, matchId: string, count: number): Promise<Ball[]> {
  const context = await scoreContext(db, matchId);
  const rows = await db
    .select()
    .from(balls)
    .where(eq(balls.matchId, matchId))
    .orderBy(desc(balls.seq))
    .limit(count);
  return rows.map((r) => rowToBall(r, context)).reverse();
}
