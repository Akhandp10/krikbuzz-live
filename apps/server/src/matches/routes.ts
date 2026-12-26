import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { SimulateInput, SinceParam } from '@krikbuzz/shared';
import { Router, type Request } from 'express';
import type { Guards } from '../auth/middleware.js';
import type { Db } from '../db/client.js';
import { parse } from '../http/errors.js';
import { rightOfWay } from '../right-of-way.js';
import { BALL_PAGE, readBallsAfter } from './balls.js';
import { controlSimulation, getMatch, listMatches, matchDetails } from './service.js';

export interface MatchEvents {
  /** An admin started, paused or resumed a match. */
  onSimulationChange?: () => void;
  /** Somebody asked for balls after one they have, as fans without a WebSocket do every few seconds. */
  onPoll?: (matchId: string, req: Request) => void;
}

export function matchRoutes(db: Db, guards: Guards, { onSimulationChange, onPoll }: MatchEvents): Router {
  const router = Router();

  router.get('/', async (_req, res) => void res.json({ matches: await listMatches(db) }));

  router.get('/:id', async (req, res) => void res.json(await matchDetails(db, req.params.id)));

  // The answer must contain every ball, and the demo gains about 34,500 a day.
  // So it is streamed page by page: complete, but never all in memory at once.
  router.get('/:id/balls', async (req, res) => {
    const since = parse(SinceParam.default(0), req.query.since);
    const { id } = await getMatch(db, req.params.id);
    if (since > 0) onPoll?.(id, req);
    // Read before the first byte goes out, so a database error can still be a clean 500.
    const first = await readBallsAfter(db, id, since);
    async function* body() {
      yield '{"balls":[';
      yield first.map((ball) => JSON.stringify(ball)).join(',');
      // A short page was the last one.
      for (let last = first; last.length === BALL_PAGE; ) {
        const next = await rightOfWay.run('page', async () => {
          last = await readBallsAfter(db, id, last.at(-1)!.seq);
          return last.map((ball) => `,${JSON.stringify(ball)}`).join('');
        });
        yield next;
      }
      yield ']}';
    }
    try {
      // pipeline waits for slow readers, and breaks the connection if a later page fails.
      await pipeline(Readable.from(body()), res.type('json'));
    } catch (err) {
      const readerLeft = (err as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE';
      if (!readerLeft) throw err;
    }
  });

  router.post('/:id/simulate', guards.requireAdmin, async (req, res) => {
    const result = await controlSimulation(db, req.params.id as string, parse(SimulateInput, req.body ?? {}));
    onSimulationChange?.();
    res.json(result);
  });

  return router;
}
