import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import compression from 'compression';
import { sql } from 'drizzle-orm';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { askRoutes } from './ai/ask/routes.js';
import { AskService } from './ai/ask/service.js';
import { createGuards } from './auth/middleware.js';
import { authRoutes } from './auth/routes.js';
import { createTokens } from './auth/tokens.js';
import { chatRoutes } from './chat/routes.js';
import { ChatService } from './chat/service.js';
import type { Db } from './db/client.js';
import type { Env } from './env.js';
import { errorHandler, notFound } from './http/errors.js';
import { noLlm } from './llm/client.js';
import type { Llm } from './llm/types.js';
import type { Logger } from './logger.js';
import { matchRoutes } from './matches/routes.js';
import { predictionRoutes } from './predictions/routes.js';
import type { Bus } from './realtime/bus.js';

export interface AppDeps {
  env: Env;
  db: Db;
  bus: Bus;
  llm?: Llm;
  /** Shown in /api/health/details. */
  llmNames?: string[];
  /** Built here by default; passed in when the caller needs to close it. */
  chat?: ChatService;
  logger: Logger;
  /** Called after an admin starts, pauses or resumes a match. */
  onSimulationChange?: () => void;
}

export function createApp(deps: AppDeps): Express {
  const { env, db, bus, logger, llm = noLlm, onSimulationChange = () => {} } = deps;
  const chat = deps.chat ?? new ChatService({ db, bus, llm, logger });
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(
    pinoHttp({
      logger,
      // Successful requests are noise at info level; failures are not.
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'debug',
      serializers: {
        req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // ws/wss spelled out because older Safari does not count them as 'self'.
          connectSrc: ["'self'", 'ws:', 'wss:'],
          // Helmet's default would load our own scripts over https even when the page was opened
          // over http, for example by IP address: a blank page. All our assets are relative anyway.
          upgradeInsecureRequests: null,
        },
      },
    }),
  );

  // The full ball list is very repetitive and shrinks about tenfold. That matters when the
  // host allows a few GB a month. The fastest level: the server may have a tenth of a CPU.
  app.use(compression({ level: 1 }));

  const api = express.Router();
  api.use(express.json({ limit: '16kb' }));
  api.get('/health', (_req, res) => void res.json({ status: 'ok' }));
  api.get('/health/details', async (req, res) => {
    const database = await db.execute(sql`select 1`).then(() => 'ok', () => 'down');
    res.json({
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      bus: bus.kind,
      llm: deps.llmNames ?? [],
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      // The load test uses this to correct for clock differences.
      serverTime: Date.now(),
      // What we take for the caller's own address, and how many proxies reported one.
      // For setting TRUST_PROXY_HOPS: `yourIp` must be your real public address.
      yourIp: req.ip,
      forwardedFor: req.headers['x-forwarded-for'] ?? null,
    });
  });
  const tokens = createTokens(env.JWT_SECRET);
  api.use('/auth', authRoutes(db, tokens, env));
  const guards = createGuards(db, tokens);
  api.use('/matches', matchRoutes(db, guards, onSimulationChange));
  api.use('/matches', predictionRoutes(db, guards));
  api.use('/matches', chatRoutes(db, guards, chat));
  api.use('/matches', askRoutes(guards, new AskService(db, llm), env.ASK_RATE_LIMIT_PER_MINUTE));
  api.use(notFound);
  app.use('/api', api);

  const webDist = resolve(import.meta.dirname, '../../web/dist');
  if (existsSync(webDist)) {
    // Vite puts a content hash in these names, so they can be cached forever. A missing
    // one is a real 404: answering with index.html would be cached as a broken script.
    app.use(
      '/assets',
      express.static(resolve(webDist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }),
    );
    app.use(express.static(webDist, { index: false }));
    // Every other path is a page of the client. Always revalidated, so a deploy shows at once.
    app.get('/{*path}', (_req, res) => {
      res.sendFile(resolve(webDist, 'index.html'), { headers: { 'Cache-Control': 'no-cache' }, cacheControl: false });
    });
  }

  app.use(errorHandler(logger));
  return app;
}
