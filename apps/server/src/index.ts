import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { CommentaryService } from './ai/commentary.js';
import { announceSummary } from './ai/summary.js';
import { createApp } from './app.js';
import { ChatService } from './chat/service.js';
import { openDatabase, waitForDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seed } from './db/seed.js';
import { loadEnv } from './env.js';
import { llmFromEnv } from './llm/from-env.js';
import { createLogger } from './logger.js';
import { announceLeaderboard } from './predictions/service.js';
import { InProcessBus } from './realtime/bus.js';
import { Hub } from './realtime/hub.js';
import { Simulator } from './sim/simulator.js';

const env = loadEnv();
const logger = createLogger(env);
// Node would print an uncaught error with all its fields. Log it safely, then let the host restart us.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (err: unknown) => {
    logger.fatal({ err }, event);
    process.exitCode = 1;
    setTimeout(() => process.exit(1), 200);
  });
}
const database = openDatabase(env.DATABASE_URL, env.DATABASE_POOL_MAX, logger);

await waitForDatabase(database.db, logger);
if (env.MIGRATE_ON_START) {
  await runMigrations(database.db);
  await seed(database.db, env, logger);
}

const bus = new InProcessBus();
if (env.REDIS_URL) logger.warn('REDIS_URL is set but the Redis bus is not built yet; using the in-process bus');
const { llm, names: llmNames } = llmFromEnv(env, logger);
const { db } = database;
const hub = new Hub({
  db,
  bus,
  logger,
  bowledHere: (id) => simulator.isBowling(id),
  proxyHops: env.TRUST_PROXY_HOPS,
  onFirstViewer: (id) => void commentary.onFirstViewer(id),
});
const chat = new ChatService({ db, bus, llm, logger });
const commentary = new CommentaryService({ db, bus, llm, logger, viewers: (id) => hub.viewers(id) });
const simulator = new Simulator({
  db,
  bus,
  logger,
  owner: randomUUID(),
  intervalMs: env.BALL_INTERVAL_MS,
  leaseTtlMs: env.LEASE_TTL_MS,
  leaseRenewMs: env.LEASE_RENEW_MS,
  // Everything slow starts here, after the ball is saved and sent. None of it is awaited.
  afterBall: ({ ball, facts, state }) => {
    const { matchId, runNo } = ball;
    commentary.onBall(ball);
    if (facts.overEnded) void announceLeaderboard(db, bus, logger, matchId);
    if (facts.inningsEnded) {
      void announceSummary({ db, bus, llm, logger }, { matchId, runNo, innings: facts.innings, state });
    }
  },
});
const server = createServer(
  createApp({
    env, db, bus, llm, llmNames, chat, logger,
    onSimulationChange: () => simulator.poke(),
    onPoll: (id, req) => hub.polled(id, req),
  }),
);
hub.attach(server);
server.listen(env.PORT, () => logger.info({ port: env.PORT }, 'listening'));
simulator.start();

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();
  // Release the lease first, so another instance can carry on without waiting for it to expire.
  await simulator.stop();
  await hub.close();
  chat.close();
  commentary.close();
  await new Promise((done) => server.close(done));
  await database.close();
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void shutdown(signal));
