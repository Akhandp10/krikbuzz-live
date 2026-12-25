import { PredictionInput } from '@krikbuzz/shared';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, type Guards } from '../auth/middleware.js';
import type { Db } from '../db/client.js';
import { parse } from '../http/errors.js';
import { getMatch } from '../matches/service.js';
import { leaderboard, myPredictions, predict } from './service.js';

const LeaderboardQuery = z.object({ scope: z.enum(['match', 'run']).default('match') });

export function predictionRoutes(db: Db, guards: Guards): Router {
  const router = Router();

  router.post('/:id/predictions', guards.requireUser, async (req, res) => {
    const input = parse(PredictionInput, req.body ?? {});
    res.status(201).json({ prediction: await predict(db, currentUser(req).id, req.params.id as string, input) });
  });

  router.get('/:id/predictions/me', guards.requireUser, async (req, res) => {
    const { id } = await getMatch(db, req.params.id as string);
    res.json(await myPredictions(db, currentUser(req).id, id));
  });

  router.get('/:id/leaderboard', async (req, res) => {
    const { scope } = parse(LeaderboardQuery, req.query);
    const match = await getMatch(db, req.params.id);
    const runNo = scope === 'run' ? match.currentRun : undefined;
    res.json({ leaderboard: await leaderboard(db, match.id, { runNo, limit: 100 }) });
  });

  return router;
}
