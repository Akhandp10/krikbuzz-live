import { upsertAdmin } from '../auth/service.js';
import type { Env } from '../env.js';
import type { Logger } from '../logger.js';
import type { Db } from './client.js';

/** Safe to run on every boot: it only adds what is missing. */
export async function seed(db: Db, env: Env, logger: Logger): Promise<void> {
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    await upsertAdmin(db, env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
  } else {
    logger.warn('ADMIN_EMAIL and ADMIN_PASSWORD are not set, so no admin was seeded');
  }
}
