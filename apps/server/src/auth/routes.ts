import { LoginInput, SignupInput, type AuthResponse, type User } from '@krikbuzz/shared';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Db } from '../db/client.js';
import type { Env } from '../env.js';
import { errorBody, parse } from '../http/errors.js';
import { login, signup } from './service.js';
import type { Tokens } from './tokens.js';

export function authRoutes(db: Db, tokens: Tokens, env: Env): Router {
  const router = Router();
  const windowSeconds = env.AUTH_RATE_LIMIT_WINDOW_SECONDS;
  router.use(
    rateLimit({
      windowMs: windowSeconds * 1000,
      limit: env.AUTH_RATE_LIMIT_MAX,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (_req, res) => {
        if (!res.getHeader('Retry-After')) res.setHeader('Retry-After', windowSeconds);
        res.status(429).json(errorBody('RATE_LIMITED', 'Too many attempts. Please wait and try again.'));
      },
    }),
  );
  const respond = async (user: User): Promise<AuthResponse> => ({
    token: await tokens.sign(user.id),
    user,
  });
  router.post('/signup', async (req, res) => {
    res.status(201).json(await respond(await signup(db, parse(SignupInput, req.body))));
  });
  router.post('/login', async (req, res) => {
    res.json(await respond(await login(db, parse(LoginInput, req.body))));
  });
  return router;
}
