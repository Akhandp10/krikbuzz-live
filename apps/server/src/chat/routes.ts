import { ChatInput } from '@krikbuzz/shared';
import { Router, type RequestHandler } from 'express';
import { currentUser, type Guards } from '../auth/middleware.js';
import type { Db } from '../db/client.js';
import { ApiError, parse } from '../http/errors.js';
import { SlidingWindow } from '../http/rate-limit.js';
import { getMatch } from '../matches/service.js';
import type { ChatService } from './service.js';

export function chatRoutes(db: Db, guards: Guards, chat: ChatService): Router {
  const router = Router();
  const window = new SlidingWindow(5, 10_000);

  // Counts every attempt when it arrives, before validation and moderation: a slow
  // check must not spread six quick messages over more than ten seconds, and
  // blocked messages count too.
  const limit: RequestHandler = (req, _res, next) => {
    const wait = window.hit(currentUser(req).id);
    if (wait > 0) throw new ApiError(429, 'RATE_LIMITED', `You are sending messages too fast. Wait ${wait} s.`, wait);
    next();
  };

  router.get('/:id/chat', async (req, res) => {
    const { id } = await getMatch(db, req.params.id);
    res.json({ messages: await chat.latest(id) });
  });

  router.post('/:id/chat', guards.requireUser, limit, async (req, res) => {
    const { text } = parse(ChatInput, req.body ?? {});
    const { id } = await getMatch(db, req.params.id as string);
    res.status(201).json({ message: await chat.post(currentUser(req), id, text) });
  });

  return router;
}
