import { AskInput } from '@krikbuzz/shared';
import { Router } from 'express';
import type { Guards } from '../../auth/middleware.js';
import { ApiError, parse } from '../../http/errors.js';
import { SlidingWindow } from '../../http/rate-limit.js';
import type { AskService } from './service.js';

export function askRoutes(guards: Guards, service: AskService, perMinute: number): Router {
  const router = Router();
  const window = new SlidingWindow(perMinute, 60_000);

  router.post('/:id/ask', async (req, res) => {
    // A login is optional. It only gives the fan a limit of their own instead of sharing the IP's.
    const user = await guards.optionalUser(req);
    const wait = window.hit(user ? `user ${user.id}` : `ip ${req.ip}`);
    if (wait > 0) throw new ApiError(429, 'RATE_LIMITED', `Too many questions. Wait ${wait} s.`, wait);
    const { question } = parse(AskInput, req.body ?? {});
    res.json(await service.ask(req.params.id, question));
  });

  return router;
}
