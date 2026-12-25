import { createMatch, type Ball, type MatchState } from '@krikbuzz/shared';
import { and, eq, lt, sql } from 'drizzle-orm';
import { summaryTemplate } from '../ai/summary.js';
import { upsertAdmin } from '../auth/service.js';
import type { Env } from '../env.js';
import type { Logger } from '../logger.js';
import { ballToRow } from '../matches/balls.js';
import { advance } from '../sim/advance.js';
import { seededRng } from '../sim/rng.js';
import type { Db } from './client.js';
import { balls, inningsSummaries, matches } from './schema.js';
import { COMETS, FALCONS, KITES, METEORS } from './seed-data.js';

/** Safe to run on every boot: it only adds what is missing and never touches played balls. */
export async function seed(db: Db, env: Env, logger: Logger): Promise<void> {
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    await upsertAdmin(db, env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
  } else {
    logger.warn('ADMIN_EMAIL and ADMIN_PASSWORD are not set, so no admin was seeded');
  }

  await db
    .insert(matches)
    .values({
      id: 'demo',
      title: 'Demo: Comets v Meteors',
      teams: [COMETS, METEORS],
      status: 'live',
      oversPerInnings: 20,
      simStatus: 'running',
      loops: true,
    })
    // The demo must be live after every boot, whatever happened before.
    .onConflictDoUpdate({ target: matches.id, set: { simStatus: 'running', status: 'live' } });

  const tomorrow = sql`date_trunc('hour', now()) + interval '1 day'`;
  await db
    .insert(matches)
    .values({
      id: 'kites-falcons',
      title: 'League, match 2: Kites v Falcons',
      teams: [KITES, FALCONS],
      status: 'upcoming',
      oversPerInnings: 20,
      startsAt: tomorrow,
    })
    .onConflictDoNothing();
  // An "upcoming" match must not show a start time in the past.
  await db
    .update(matches)
    .set({ startsAt: tomorrow })
    .where(and(eq(matches.status, 'upcoming'), lt(matches.startsAt, sql`now()`)));

  await seedCompletedMatch(db);
}

async function seedCompletedMatch(db: Db): Promise<void> {
  const id = 'falcons-comets';
  const [existing] = await db.select({ id: matches.id }).from(matches).where(eq(matches.id, id));
  if (existing) return;

  const rng = seededRng(2026);
  const startedAt = Date.now() - 24 * 3600_000;
  let state: MatchState = createMatch([FALCONS, COMETS], 20, 0);
  const played: Ball[] = [];
  while (!state.result) {
    const seq = played.length + 1;
    const next = advance(state, { matchId: id, runNo: 1, seq, ts: startedAt + seq * 40_000 }, rng);
    state = next.state;
    played.push(next.ball);
  }
  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(matches)
      .values({
        id,
        title: 'League, match 1: Falcons v Comets',
        teams: state.teams,
        status: 'completed',
        oversPerInnings: 20,
        engineState: state,
        lastSeq: played.length,
        startsAt: new Date(startedAt),
      })
      .onConflictDoNothing() // Another instance may be seeding at the same moment.
      .returning({ id: matches.id });
    if (inserted.length === 0) return;
    await tx.insert(balls).values(played.map((b) => ballToRow(b, state)));
    await tx
      .insert(inningsSummaries)
      .values(([1, 2] as const).map((innings) => ({ matchId: id, runNo: 1, innings, ...summaryTemplate(state, innings), source: 'template' as const })));
  });
}
