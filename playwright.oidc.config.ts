import { defineConfig, devices } from '@playwright/test';

/** Live OIDC against already-running `npm start` on localhost:3000 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'oidc.spec.ts',
  timeout: 120_000,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
