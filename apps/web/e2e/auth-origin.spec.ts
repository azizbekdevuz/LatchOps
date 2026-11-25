import { expect, test } from '@playwright/test';

const email = 'auth-origin-test@example.com';
const password = 'latchops-auth-origin-test';

test('protected routes stay on the bound port and a test user can sign in and out', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL ?? '').origin;
  expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(origin).not.toContain(':3000');
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const dashboard = await request.get('/dashboard', { maxRedirects: 0 });
  expect([302, 307]).toContain(dashboard.status());
  const dashboardLocation = dashboard.headers().location ?? '';
  expect(dashboardLocation.startsWith('/auth/signin')).toBe(true);
  expect(dashboardLocation).not.toContain('localhost:3000');
  expect(dashboardLocation).toContain('callbackUrl=%2Fdashboard');

  const history = await request.get('/history', { maxRedirects: 0 });
  expect([302, 307]).toContain(history.status());
  expect(history.headers().location ?? '').toContain('/auth/signin');
  expect(history.headers().location ?? '').not.toContain('localhost:3000');

  await page.goto('/dashboard');
  await expect(page).toHaveURL(`${origin}/auth/signin?callbackUrl=%2Fdashboard`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('Invalid email or password')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${origin.replace(/[.]/g, '\\.')}/auth/signin`));

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(`${origin}/dashboard`);
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();

  await page.goto('/history');
  await expect(page).toHaveURL(`${origin}/history`);

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect(page).toHaveURL(new RegExp(`^${origin.replace(/[.]/g, '\\.')}/?$`));
  await page.goto('/dashboard');
  await expect(page).toHaveURL(new RegExp(`${origin.replace(/[.]/g, '\\.')}/auth/signin`));

  expect(pageErrors).toEqual([]);
});
