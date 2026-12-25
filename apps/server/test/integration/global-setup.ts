import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { openDatabase } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createLogger } from '../../src/logger.js';

declare module 'vitest' {
  export interface ProvidedContext {
    adminUrl: string;
    templateDb: string;
  }
}

/**
 * Migrate one template database; each test file then clones it (a few ms).
 * Files get full isolation and can run in parallel against real Postgres.
 */
export default async function setup(project: TestProject) {
  const adminUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@localhost:54330/krikbuzz';
  const templateDb = `krikbuzz_test_tpl_${process.pid}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${templateDb}`);

  const url = new URL(adminUrl);
  url.pathname = `/${templateDb}`;
  const database = openDatabase(url.href, 2, createLogger({ LOG_LEVEL: 'silent' }));
  await runMigrations(database.db);
  await database.close();

  project.provide('adminUrl', adminUrl);
  project.provide('templateDb', templateDb);

  return async () => {
    await admin.query(`drop database if exists ${templateDb} with (force)`);
    await admin.end();
  };
}
