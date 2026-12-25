import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { ChatService } from './chat/service.js';
import { openDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seed } from './db/seed.js';
import { loadEnv } from './env.js';
import { noLlm } from './llm/client.js';
import type { Llm } from './llm/types.js';
import { createLogger } from './logger.js';
import { announceLeaderboard } from './predictions/service.js';
import { InProcessBus } from './realtime/bus.js';
import { Hub } from './realtime/hub.js';
import { Simulator } from './sim/simulator.js';

const env = loadEnv();
const logger = createLogger(env);
const database = openDatabase(env.DATABASE_URL, env.DATABASE_POOL_MAX, logger);

if (env.MIGRATE_ON_START) {
  await runMigrations(database.db);
  await seed(database.db, env, logger);
}

const bus = new InProcessBus();
if (env.REDIS_URL) logger.warn('REDIS_URL is set but the Redis bus is not built yet; using the in-process bus');
const simulator = new Simulator({
  db: database.db,
  bus,
  logger,
  owner: randomUUID(),
  intervalMs: env.BALL_INTERVAL_MS,
  leaseTtlMs: env.LEASE_TTL_MS,
  leaseRenewMs: env.LEASE_RENEW_MS,
  afterBall: ({ ball, facts }) => {
    if (facts.overEnded) void announceLeaderboard(database.db, bus, logger, ball.matchId);
  },
});
const llm: Llm = noLlm; // Real providers arrive with phase 9.
const chat = new ChatService({ db: database.db, bus, llm, logger });
const server = createServer(
  createApp({ env, db: database.db, bus, llm, chat, logger, onSimulationChange: () => simulator.poke() }),
);
const hub = new Hub({ db: database.db, bus, logger });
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
  await new Promise((done) => server.close(done));
  await database.close();
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void shutdown(signal));
