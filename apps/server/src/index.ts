import { createServer } from 'node:http';
import { createApp } from './app.js';
import { openDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seed } from './db/seed.js';
import { loadEnv } from './env.js';
import { createLogger } from './logger.js';

const env = loadEnv();
const logger = createLogger(env);
const database = openDatabase(env.DATABASE_URL, env.DATABASE_POOL_MAX, logger);

if (env.MIGRATE_ON_START) {
  await runMigrations(database.db);
  await seed(database.db, env, logger);
}

const server = createServer(createApp({ env, db: database.db, logger }));
server.listen(env.PORT, () => logger.info({ port: env.PORT }, 'listening'));

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();
  await new Promise((done) => server.close(done));
  await database.close();
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void shutdown(signal));
