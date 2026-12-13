import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

function captureConflict() {
  const root = realpathSync(tmpdir());
  const repo = mkdtempSync(join(root, 'latchops-localization-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    git('init', '-b', 'main');
    git('config', 'user.name', 'LatchOps localization fixture');
    git('config', 'user.email', 'fixture@example.test');
    git('config', 'commit.gpgsign', 'false');
    const file = join(repo, 'settings.env');
    writeFileSync(file, 'MODE=base\n');
    git('add', '--', 'settings.env');
    git('commit', '-m', 'base');
    git('switch', '-c', 'incoming');
    writeFileSync(file, 'MODE=incoming\nAPI_TOKEN=synthetic-localization-incoming\n');
    git('commit', '-am', 'incoming');
    git('switch', 'main');
    writeFileSync(file, 'MODE=current\nAPI_TOKEN=synthetic-localization-current\n');
    git('commit', '-am', 'current');
    expect(() => git('merge', 'incoming')).toThrow();
    return execFileSync(process.execPath, [resolve('../cli/dist/index.js'), 'snapshot'], { cwd: repo });
  } finally {
    const target = realpathSync(repo);
    if (dirname(target) !== root || !basename(target).startsWith('latchops-localization-')) throw new Error('Unexpected fixture path');
    rmSync(target, { recursive: true, force: true });
  }
}

async function expectNoPageOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

test('public policy pages preserve language and fit mobile without signing in', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await page.getByRole('link', { name: '개인정보 처리방침' }).click();
  await expect(page.getByRole('heading', { name: '개인정보 처리방침', level: 1 })).toBeVisible();
  await page.getByRole('combobox', { name: '언어' }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'Privacy policy', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Terms of use' }).click();
  await expect(page.getByRole('heading', { name: 'Terms of use', level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expectNoPageOverflow(page);
});

test('Korean is server-rendered by default and English persists across routes and reload', async ({ page }) => {
  const response = await page.request.get('/');
  expect(await response.text()).toMatch(/<html[^>]*lang="ko"/);
  await page.goto('/');
  await expect(page.getByRole('link', { name: '병합 충돌 검토' })).toBeVisible();
  await expect(page.getByText('lops snapshot --output snapshot.json', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'CLI 설치' })).toHaveAttribute('href', 'https://www.npmjs.com/package/latchops');
  await expect(page.getByRole('link', { name: '소스 ZIP과 로컬 실행 안내' })).toHaveAttribute('href', 'https://github.com/azizbekdevuz/LatchOps/releases/latest');
  await page.getByRole('combobox', { name: '언어' }).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('CLI uploads to this site require a token issued through the API.', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Review a merge' }).click();
  await expect(page.getByRole('heading', { name: 'Review the evidence before anyone touches the merge.' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.goto('/auth/signin');
  await expect(page.getByText('Don’t have an account?', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Sign up', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Sign in to your account' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.goto('/review');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ko');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await expect(page.getByRole('heading', { name: '병합하기 전에 충돌 근거부터 확인하세요.' })).toBeVisible();
});

test('navigation works by keyboard and primary pages fit phone and tablet widths', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: '본문 바로가기' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  const menu = page.getByRole('button', { name: '메뉴 열기 또는 닫기' });
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
  await expectNoPageOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('korean-home-mobile.png'), fullPage: true });
  await menu.click();
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '복구 검토' }).click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expectNoPageOverflow(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expectNoPageOverflow(page);
  await page.goto('/auth/signin');
  await expect(page.getByLabel('이메일')).toBeVisible();
  await expectNoPageOverflow(page);
});

test('Korean mobile Review localizes validation and evidence while protecting approval', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/review');
  await page.getByLabel('스냅샷 JSON').fill('invalid JSON');
  await page.getByRole('button', { name: '스냅샷 가져오기', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('올바른 JSON이 아닙니다.');
  await page.getByRole('button', { name: /^S07 / }).click();
  await expect(page.getByRole('heading', { name: '근거 스냅샷' })).toBeVisible();
  await expect(page.locator('#explanation')).toContainText('검증된 근거');
  await expect(page.locator('#explanation')).toContainText('결제가 정상적으로 완료되었습니다');
  await expect(page.getByRole('button', { name: '설명 생성' })).toBeDisabled();
  const reason = page.getByRole('textbox', { name: '판단 근거' });
  await reason.fill('원문과 사용자 안내 문구를 비교한 결과입니다.');
  await expect(page.getByRole('button', { name: /^승인 / })).toBeDisabled();
  await page.getByRole('radio', { name: /Jun/ }).click();
  await expect(page.getByRole('button', { name: '거절', exact: true })).toBeEnabled();
  await expectNoPageOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('korean-review-mobile.png'), fullPage: true });
  await page.getByRole('combobox', { name: '언어' }).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('textbox', { name: 'Decision reason' })).toHaveValue('원문과 사용자 안내 문구를 비교한 결과입니다.');
  await expectNoPageOverflow(page);
});

test('Korean mobile dashboard, conflicts and history work with a signed-in snapshot', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  await page.getByLabel('이메일').fill('auth-origin-test@example.com');
  await page.getByLabel('비밀번호').fill('latchops-auth-origin-test');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText('lops snapshot --output snapshot.json', { exact: true })).toBeVisible();
  await page.getByLabel('JSON 파일 선택').setInputFiles({
    name: 'viewport-test-snapshot.json',
    mimeType: 'application/json',
    buffer: captureConflict(),
  });
  await page.getByRole('button', { name: '진단 시작' }).click();
  await expect(page).toHaveURL(/\/incident\/[^/]+$/);
  await page.getByRole('button', { name: /^충돌/ }).click();
  await expect(page.getByText('주변 코드', { exact: true })).toBeVisible();
  await expect(page.getByText(/API_TOKEN=\[REDACTED:secret\]/).first()).toBeVisible();
  await expect(page.getByText(/synthetic-localization-(incoming|current)/)).toHaveCount(0);
  const record = await page.request.get(page.url().replace('/incident/', '/api/incident/'));
  expect(record.ok()).toBe(true);
  expect(await record.text()).not.toContain('synthetic-localization-');
  await expectNoPageOverflow(page);
  await page.getByRole('button', { name: '처리 기록', exact: true }).click();
  await expect(page.getByRole('heading', { name: '처리 기록 없음' })).toBeVisible();
  await expectNoPageOverflow(page);

  await page.goto('/history');
  const entry = page.locator('button[aria-haspopup="dialog"]').filter({ hasText: '병합 충돌' }).first();
  await entry.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '세션 열기' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(entry).toBeFocused();
  await expectNoPageOverflow(page);
});
