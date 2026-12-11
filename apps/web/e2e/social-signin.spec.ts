import { expect, test } from '@playwright/test';

for (const route of ['/auth/signin', '/auth/signup']) {
  test(`${route} shows only OAuth providers advertised by the auth server`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'latchops_locale', value: 'en', url: baseURL! }]);
    let includeGoogle = false;
    await page.route('**/api/auth/providers', (request) => request.fulfill({
      json: includeGoogle ? { google: { id: 'google', type: 'oidc' } } : {},
    }));

    const providers = page.waitForResponse('**/api/auth/providers');
    await page.goto(route);
    await providers;
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continue with Kakao' })).toHaveCount(0);
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();

    includeGoogle = true;
    await page.reload();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with Kakao' })).toHaveCount(0);
  });
}
