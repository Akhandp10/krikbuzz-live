import type { Ball, Score } from '@krikbuzz/shared';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { balls } from '../db/schema.js';

export const BALL_PAGE = 500;
const MAX_INT4 = 2_147_483_647;

export const ballToRow = (b: Ball): typeof balls.$inferInsert => ({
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
  score: b.score,
  commentary: b.commentary,
  commentarySource: b.commentarySource,
  createdAt: new Date(b.ts),
});

export const rowToBall = (r: typeof balls.$inferSelect): Ball => ({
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
  score: r.score as Score,
  commentary: r.commentary,
  commentarySource: r.commentarySource,
  ts: r.createdAt.getTime(),
});

/** One page of balls after `since`, ascending. An empty page means there are no more. */
export async function readBallsAfter(db: Db, matchId: string, since: number, limit = BALL_PAGE): Promise<Ball[]> {
  const rows = await db
    .select()
    .from(balls)
    .where(and(eq(balls.matchId, matchId), gt(balls.seq, Math.min(since, MAX_INT4))))
    .orderBy(asc(balls.seq))
    .limit(limit);
  return rows.map(rowToBall);
}

/** The newest `count` balls, ascending. */
export async function readRecentBalls(db: Db, matchId: string, count: number): Promise<Ball[]> {
  const rows = await db
    .select()
    .from(balls)
    .where(eq(balls.matchId, matchId))
    .orderBy(desc(balls.seq))
    .limit(count);
  return rows.map(rowToBall).reverse();
}
