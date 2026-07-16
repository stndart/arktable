import { test, expect } from '@playwright/test';

// Run with: E2E_BASE_PATH=/arktable PUBLIC_ORIGIN=http://127.0.0.1:3000 npx playwright test e2e/basepath.spec.ts
// (webServer env in playwright.config reads E2E_BASE_PATH)

test.describe('base path', () => {
  test.skip(
    !process.env.E2E_BASE_PATH || process.env.E2E_BASE_PATH === '/',
    'Set E2E_BASE_PATH=/arktable to run',
  );

  test('serves under prefix', async ({ request }) => {
    const base = process.env.E2E_BASE_PATH || '/arktable';
    const health = await request.get(`${base}/api/health`);
    expect(health.ok()).toBeTruthy();
  });
});
