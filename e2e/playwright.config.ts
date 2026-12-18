import { defineConfig } from '@playwright/test';

/**
 * Browser end-to-end tests against the internal test environment. Start it first:
 *
 *   scripts/test-env/up.sh
 *   pnpm --filter @jobocate/e2e e2e
 *
 * Settings come from infra/test-env/.env (tester password, Keycloak admin). Tests add their own
 * made-up people, so they can run again on the same environment.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: process.env.E2E_RECRUITER_URL ?? 'http://localhost:3001',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'static', testMatch: /static\..*\.spec\.ts/ },
    { name: 'stack', testIgnore: /static\..*\.spec\.ts/ },
  ],
});
