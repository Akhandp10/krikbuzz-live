import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { SimulateInput, SinceParam } from '@krikbuzz/shared';
import { Router } from 'express';
import type { Guards } from '../auth/middleware.js';
import type { Db } from '../db/client.js';
import { parse } from '../http/errors.js';
import { restAfter } from '../yield.js';
import { BALL_PAGE, readBallsAfter } from './balls.js';
import { controlSimulation, getMatch, listMatches, matchDetails } from './service.js';

export function matchRoutes(db: Db, guards: Guards, onSimulationChange: () => void): Router {
  const router = Router();

  router.get('/', async (_req, res) => void res.json({ matches: await listMatches(db) }));

  router.get('/:id', async (req, res) => void res.json(await matchDetails(db, req.params.id)));

  // The answer must contain every ball, and the demo gains about 34,500 a day.
  // So it is streamed page by page: complete, but never all in memory at once.
  router.get('/:id/balls', async (req, res) => {
    const since = parse(SinceParam.default(0), req.query.since);
    const { id } = await getMatch(db, req.params.id);
    // Read before the first byte goes out, so a database error can still be a clean 500.
    const first = await readBallsAfter(db, id, since);
    async function* body() {
      yield '{"balls":[';
      let startedAt = performance.now();
      for (let page = first; page.length > 0; page = await readBallsAfter(db, id, page.at(-1)!.seq)) {
        yield (page === first ? '' : ',') + page.map((ball) => JSON.stringify(ball)).join(',');
        if (page.length < BALL_PAGE) break; // That was the end.
        await restAfter(startedAt);
        startedAt = performance.now();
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
    onSimulationChange();
    res.json(result);
  });

  return router;
}
