import {
  openSlots,
  toScore,
  toScorecard,
  type MatchPosition,
  type MatchState,
  type MatchSummary,
  type SimulateInput,
  type Team,
} from '@krikbuzz/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '../db/client.js';
import { inningsSummaries, matches } from '../db/schema.js';
import { ApiError } from '../http/errors.js';

type MatchRow = typeof matches.$inferSelect;

export const unknownMatch = () => new ApiError(404, 'MATCH_NOT_FOUND', 'There is no match with this id.');

export async function findMatch(db: Db, id: string): Promise<MatchRow | null> {
  const [row] = await db.select().from(matches).where(eq(matches.id, id));
  return row ?? null;
}

export async function getMatch(db: Db, id: string): Promise<MatchRow> {
  const row = await findMatch(db, id);
  if (!row) throw unknownMatch();
  return row;
}

export const stateOf = (row: MatchRow) => row.engineState as MatchState | null;

export const positionOf = (row: MatchRow): MatchPosition => ({
  state: stateOf(row),
  runNo: row.currentRun,
  oversPerInnings: row.oversPerInnings,
  loops: row.loops,
});

const DAY_MS = 24 * 3600_000;
/**
 * When a match starts. No real match stands behind the upcoming one, so its start moves on by whole
 * days once it has passed. This is worked out for every request, so it holds however long the server runs.
 */
export function startOf({ status, startsAt }: Pick<MatchRow, 'status' | 'startsAt'>, now = Date.now()): Date | null {
  if (!startsAt || status !== 'upcoming' || startsAt.getTime() > now) return startsAt;
  const days = Math.floor((now - startsAt.getTime()) / DAY_MS) + 1;
  return new Date(startsAt.getTime() + days * DAY_MS);
}

export function summarize(row: MatchRow): MatchSummary {
  const state = stateOf(row);
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    teams: (row.teams as [Team, Team]).map(({ name, short }) => ({ name, short })),
    oversPerInnings: row.oversPerInnings,
    currentRun: row.currentRun,
    lastSeq: row.lastSeq,
    startsAt: startOf(row)?.toISOString() ?? null,
    score: state && toScore(state),
  };
}

export async function listMatches(db: Db): Promise<MatchSummary[]> {
  const rows = await db.select().from(matches).orderBy(asc(matches.id));
  const order = { live: 0, upcoming: 1, completed: 2 };
  return rows.map(summarize).sort((a, b) => order[a.status] - order[b.status]);
}

export async function matchDetails(db: Db, id: string) {
  const row = await getMatch(db, id);
  const { score, ...match } = summarize(row);
  const state = stateOf(row);
  const summaries = await db
    .select({
      runNo: inningsSummaries.runNo,
      innings: inningsSummaries.innings,
      summary: inningsSummaries.summary,
      highlights: sql<string[]>`${inningsSummaries.highlights}`,
      source: inningsSummaries.source,
    })
    .from(inningsSummaries)
    .where(and(eq(inningsSummaries.matchId, id), eq(inningsSummaries.runNo, row.currentRun)))
    .orderBy(asc(inningsSummaries.innings));
  return {
    match,
    scoreboard: score,
    scorecard: state ? toScorecard(state) : [],
    predictionWindow: openSlots(positionOf(row)),
    summaries,
    latestSeq: row.lastSeq,
  };
}

/** Records what the admin wants. The simulator that holds (or claims) the lease acts on it. */
export function controlSimulation(db: Db, id: string, { action }: z.output<typeof SimulateInput>) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(matches).where(eq(matches.id, id)).for('update');
    if (!row) throw unknownMatch();
    // The looping demo must always be live.
    if (row.loops && action === 'pause') {
      throw new ApiError(409, 'DEMO_ALWAYS_LIVE', 'The demo match cannot be paused.');
    }
    if (action !== 'start' && row.simStatus === 'idle') {
      throw new ApiError(409, 'NOT_RUNNING', 'This match has not been started.');
    }
    const simStatus = action === 'pause' ? ('paused' as const) : ('running' as const);
    if (row.simStatus !== simStatus) {
      await tx.update(matches).set({ simStatus, status: 'live' }).where(eq(matches.id, id));
    }
    return { matchId: id, status: simStatus, currentRun: row.currentRun, lastSeq: row.lastSeq };
  });
}
