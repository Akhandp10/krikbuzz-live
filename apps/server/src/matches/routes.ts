import { once } from 'node:events';
import { SimulateInput, SinceParam } from '@krikbuzz/shared';
import { Router } from 'express';
import type { Guards } from '../auth/middleware.js';
import type { Db } from '../db/client.js';
import { parse } from '../http/errors.js';
import { readBallsAfter } from './balls.js';
import { controlSimulation, getMatch, listMatches, matchDetails } from './service.js';

export function matchRoutes(db: Db, guards: Guards, onSimulationChange: () => void): Router {
  const router = Router();

  router.get('/', async (_req, res) => void res.json({ matches: await listMatches(db) }));

  router.get('/:id', async (req, res) => void res.json(await matchDetails(db, req.params.id)));

  // The answer must contain every ball, and the demo gains about 34,500 a day.
  // So it is streamed page by page: complete, but never all in memory at once.
  router.get('/:id/balls', async (req, res) => {
    let cursor = parse(SinceParam.default(0), req.query.since);
    const { id } = await getMatch(db, req.params.id);
    let page = await readBallsAfter(db, id, cursor);
    res.type('json').write('{"balls":[');
    let separator = '';
    while (page.length > 0 && !res.destroyed) {
      const chunk = separator + page.map((ball) => JSON.stringify(ball)).join(',');
      separator = ',';
      if (!res.write(chunk)) await Promise.race([once(res, 'drain'), once(res, 'close')]);
      cursor = page.at(-1)!.seq;
      page = await readBallsAfter(db, id, cursor);
    }
    res.end(']}');
  });

  router.post('/:id/simulate', guards.requireAdmin, async (req, res) => {
    const result = await controlSimulation(db, req.params.id as string, parse(SimulateInput, req.body ?? {}));
    onSimulationChange();
    res.json(result);
  });

  return router;
}
