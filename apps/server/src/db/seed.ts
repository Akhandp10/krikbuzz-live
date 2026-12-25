import type { Env } from '../env.js';
import type { Logger } from '../logger.js';
import type { Db } from './client.js';

/** Safe to run on every boot: it only adds what is missing. */
export async function seed(_db: Db, _env: Env, logger: Logger): Promise<void> {
  logger.info('seed complete');
}
