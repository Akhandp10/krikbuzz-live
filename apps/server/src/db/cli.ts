import { loadEnv } from '../env.js';
import { createLogger } from '../logger.js';
import { openDatabase } from './client.js';
import { runMigrations } from './migrate.js';
import { seed } from './seed.js';

const env = loadEnv();
const logger = createLogger(env);
const database = openDatabase(env.DATABASE_URL, env.DATABASE_POOL_MAX, logger);
try {
  const command = process.argv[2];
  if (command === 'migrate') await runMigrations(database.db);
  else if (command === 'seed') await seed(database.db, env, logger);
  else throw new Error('usage: cli.ts migrate|seed');
  logger.info(`${command} finished`);
} finally {
  await database.close();
}
