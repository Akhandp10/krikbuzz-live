import { defineConfig, devices } from '@playwright/test';

/** Runs against a server that is already up: E2E_URL=http://localhost:3000 npm run test:e2e */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  projects: [
    { name: 'fans', testIgnore: 'admin.spec.ts' },
    // Starts the match that other tests expect to be "not started", so it goes last.
    { name: 'admin', testMatch: 'admin.spec.ts', dependencies: ['fans'] },
  ],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_URL ?? 'http://localhost:3000',
    viewport: { width: 360, height: 740 },
    hasTouch: true,
  },
});
