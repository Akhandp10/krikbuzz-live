import { pointsFor, BUCKETS, type Ball, type BallFacts } from '@krikbuzz/shared';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { predictions } from '../db/schema.js';

/**
 * Settles predictions for the ball that was just bowled, inside its transaction.
 * So the over's last ball and the points are saved together or not at all, and
 * `status = 'open'` means each prediction can be settled only once.
 */
export async function settlePredictions(tx: Tx, ball: Ball, facts: BallFacts): Promise<void> {
  if (!facts.overEnded) return;
  const openInRun = and(
    eq(predictions.matchId, ball.matchId),
    eq(predictions.runNo, ball.runNo),
    eq(predictions.status, 'open'),
  );

  for (const bucket of BUCKETS) {
    await tx
      .update(predictions)
      .set({
        status: 'scored',
        points: pointsFor(bucket, facts.overRuns),
        overRuns: facts.overRuns,
        // now() is fixed per transaction: fans who scored in the same over tie on time.
        scoredAt: sql`now()`,
      })
      .where(
        and(
          openInRun,
          eq(predictions.innings, ball.innings),
          eq(predictions.over, ball.over),
          eq(predictions.bucket, bucket),
        ),
      );
  }

  // An innings that ends early leaves predicted overs that will never be bowled.
  if (!facts.inningsEnded) return;
  await tx
    .update(predictions)
    .set({ status: 'void' })
    .where(and(openInRun, eq(predictions.innings, ball.innings), gt(predictions.over, ball.over)));
}
