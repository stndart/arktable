import { defineConfig, devices } from '@playwright/test';

const port = process.env.E2E_PORT || '3456';
const basePath = process.env.E2E_BASE_PATH || '/';
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || origin,
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npx tsx src/server/index.ts',
    url: `${origin}${basePath === '/' ? '' : basePath}/api/health`,
    reuseExistingServer: false,
    env: {
      ...process.env,
      PORT: port,
      HOST: '127.0.0.1',
      BASE_PATH: basePath,
      PUBLIC_ORIGIN: origin,
      DATA_DIR: './data-e2e',
      SESSION_SECRET: 'e2e-secret',
      ADMIN_PATH: 'x7k9m2admin',
      ADMIN_TOKEN: 'e2e-admin',
      OIDC_ENABLED: 'false',
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
