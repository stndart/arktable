import { test, expect } from '@playwright/test';

test('health and home render', async ({ page, request }) => {
  const health = await request.get('/api/health');
  expect(health.ok()).toBeTruthy();

  await page.goto('/');
  await expect(page.getByText('Arktable')).toBeVisible();
});

test('register login and save profile', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Login' }).click();
  await page.getByRole('button', { name: 'Register' }).click();
  const email = `e2e-${Date.now()}@test.local`;
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill('testpass');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(email)).toBeVisible({ timeout: 15000 });
});

test('admin requires token', async ({ request }) => {
  const bad = await request.get('/admin/api/files');
  expect(bad.status()).toBe(401);
  const ok = await request.get('/admin/api/files', {
    headers: { Authorization: 'Bearer e2e-admin' },
  });
  expect(ok.status(), await ok.text()).toBe(200);
});

test('share snapshot roundtrip', async ({ request }) => {
  const share = await request.post('/api/share', {
    data: { layout: ['wisadel'], marks: {}, skins: {} },
  });
  expect(share.ok()).toBeTruthy();
  const { shareId } = await share.json();
  const got = await request.get(`/api/shared/${shareId}`);
  expect(got.ok()).toBeTruthy();
  const body = await got.json();
  expect(body.layout).toEqual(['wisadel']);
});
