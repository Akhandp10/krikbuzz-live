import {
  checkSlot,
  type LeaderboardRow,
  type Prediction,
  type PredictionInput,
} from '@krikbuzz/shared';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '../db/client.js';
import { matches, predictions, users } from '../db/schema.js';
import { ApiError } from '../http/errors.js';
import type { Logger } from '../logger.js';
import { positionOf, unknownMatch } from '../matches/service.js';
import type { Bus } from '../realtime/bus.js';

const asPrediction = {
  runNo: predictions.runNo,
  innings: predictions.innings,
  over: predictions.over,
  bucket: predictions.bucket,
  status: predictions.status,
  points: predictions.points,
  overRuns: predictions.overRuns,
};

/**
 * Saves a prediction if its over has not started.
 *
 * The shared lock on the match row is what makes the check safe. The ball
 * transaction needs the exclusive lock, so the over cannot start between our
 * check and our commit. Fans do not block each other, as shared locks coexist.
 */
export function predict(
  db: Db,
  userId: string,
  matchId: string,
  input: z.output<typeof PredictionInput>,
): Promise<Prediction> {
  return db.transaction(async (tx) => {
    const [match] = await tx.select().from(matches).where(eq(matches.id, matchId)).for('share');
    if (!match) throw unknownMatch();

    const check = checkSlot(positionOf(match), input.innings, input.over);
    if (!check.ok) {
      throw check.reason === 'locked'
        ? new ApiError(409, 'PREDICTION_LOCKED', 'This over has already started.')
        : new ApiError(409, 'PREDICTION_NOT_OPEN', 'This over cannot be predicted yet.');
    }
    // The unique index decides who is first, even for two requests at the same instant.
    const [saved] = await tx
      .insert(predictions)
      .values({ userId, matchId, ...check.slot, bucket: input.bucket })
      .onConflictDoNothing()
      .returning(asPrediction);
    if (!saved) throw new ApiError(409, 'ALREADY_PREDICTED', 'You have already predicted this over.');
    return saved;
  });
}

/** The user's newest predictions, with totals over all of them. */
export async function myPredictions(db: Db, userId: string, matchId: string) {
  const mine = and(eq(predictions.userId, userId), eq(predictions.matchId, matchId));
  const [list, [totals]] = await Promise.all([
    db
      .select(asPrediction)
      .from(predictions)
      .where(mine)
      .orderBy(desc(predictions.runNo), desc(predictions.innings), desc(predictions.over))
      .limit(100),
    db
      .select({
        points: sql<number>`coalesce(sum(${predictions.points}), 0)::int`,
        correct: sql<number>`(count(*) filter (where ${predictions.points} = 10))::int`,
        played: sql<number>`(count(*) filter (where ${predictions.status} = 'scored'))::int`,
      })
      .from(predictions)
      .where(mine),
  ]);
  return { predictions: list, totals: totals! };
}

/**
 * Best first: points, then correct predictions, then who got there first, which is
 * the time of the last prediction that earned points. Fans equal on all three
 * share a rank. Someone whose first over is still being played shows with 0.
 */
export async function leaderboard(
  db: Db,
  matchId: string,
  options: { runNo?: number; limit: number },
): Promise<LeaderboardRow[]> {
  const totals = db.$with('totals').as(
    db
      .select({
        userId: predictions.userId,
        points: sql<number>`coalesce(sum(${predictions.points}), 0)::int`.as('points'),
        correct: sql<number>`(count(*) filter (where ${predictions.points} = 10))::int`.as('correct'),
        played: sql<number>`(count(*) filter (where ${predictions.status} = 'scored'))::int`.as('played'),
        reachedAt: sql`max(${predictions.scoredAt}) filter (where ${predictions.points} > 0)`.as('reached_at'),
      })
      .from(predictions)
      .where(
        and(
          eq(predictions.matchId, matchId),
          ne(predictions.status, 'void'),
          options.runNo === undefined ? undefined : eq(predictions.runNo, options.runNo),
        ),
      )
      .groupBy(predictions.userId),
  );
  const rank = sql<number>`(rank() over (order by ${totals.points} desc, ${totals.correct} desc, ${totals.reachedAt} asc nulls last))::int`;
  return db
    .with(totals)
    .select({
      rank,
      userId: totals.userId,
      name: users.name,
      points: totals.points,
      correct: totals.correct,
      played: totals.played,
    })
    .from(totals)
    .innerJoin(users, eq(users.id, totals.userId))
    .orderBy(asc(rank), asc(users.name), asc(totals.userId))
    .limit(options.limit);
}

/** Broadcasts the top ten. Runs beside the ball path, so it reports its own failures. */
export async function announceLeaderboard(db: Db, bus: Bus, logger: Logger, matchId: string): Promise<void> {
  try {
    const top = await leaderboard(db, matchId, { limit: 10 });
    bus.publish({ kind: 'message', matchId, message: { type: 'leaderboard', matchId, leaderboard: top } });
  } catch (err) {
    logger.error({ err, matchId }, 'could not broadcast the leaderboard');
  }
}
