import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'latchops_locale', value: 'en', url: baseURL! }]);
});

async function openScenario(page: Page, id: string) {
  await page.goto('/review');
  await page.getByRole('button', { name: new RegExp('^' + id + ' ') }).click();
  await expect(page).toHaveURL(/\/review\/inc_/, { timeout: 70_000 });
  await expect(page.getByRole('heading', { name: 'Evidence snapshot' })).toBeVisible();
}

async function explain(page: Page) {
  const button = page.getByRole('button', { name: 'Generate explanation' });
  await expect(button).toBeDisabled();
  await page.getByRole('button', { name: 'Grant consent for this evidence' }).click();
  await button.click();
}

test('discloses the Claude transfer and binds the consent request to the displayed snapshot', async ({ page }) => {
  await page.route('**/api/review/meta', async (route) => {
    const upstream = await route.fetch();
    await route.fulfill({ response: upstream, json: {
      ...await upstream.json(),
      provider: { id: 'anthropic', model: 'claude-opus-5-5', local: false, configured: true },
    } });
  });
  await page.route('**/api/review/incidents/*/consent', (route) =>
    route.fulfill({ status: 409, json: { error: 'Claude consent no longer matches this review. Refresh and try again.' } }));
  await openScenario(page, 'S07');
  const explanation = page.locator('#explanation');
  await expect(explanation.getByText(/sends authorized, redacted facts to Anthropic and may incur a charge/)).toBeVisible();
  await expect(explanation.getByRole('button', { name: 'Generate explanation' })).toBeDisabled();
  const consent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/consent'));
  await explanation.getByRole('button', { name: 'Grant consent for this evidence' }).click();
  expect((await consent).postDataJSON()).toMatchObject({
    action: 'grant', provider: 'anthropic', model: 'claude-opus-5-5', evidenceHash: expect.stringMatching(/^[a-f\d]{64}$/),
    snapshotId: expect.any(String),
  });
  await expect(explanation.getByRole('alert')).toContainText('Refresh and try again.');
  await expect(explanation.getByText(/결제가 정상적으로 완료되었습니다/).first()).toBeVisible();
});

for (const [id, text] of [
  ['S03', /5000.*2500|2500.*5000/],
  ['S05', /observed value masked/],
  ['S06', /HEALTHCHECK_PATH/],
  ['S07', /결제가 정상적으로 완료되었습니다/],
  ['S08', /8443.*9090/],
  ['S09', /base observed, ours observed, theirs absent/],
  ['S10', /inspect the full .* side of this truncated hunk/i],
  ['S20', /v2\.0 beta/],
  ['S21', /all omitted unmerged paths/],
] as const) {
  test(`${id} renders a grounded result through the local model transport`, async ({ page }) => {
    await openScenario(page, id);
    const explanation = page.locator('#explanation');
    await expect(explanation.getByText(text).first()).toBeVisible();
    await explain(page);
    await expect(explanation.getByText('accepted', { exact: true })).toBeVisible();
    await expect(explanation.getByText(text).first()).toBeVisible();
    if (id === 'S05') {
      await expect(explanation.getByText(/Compare the masked settings locally/)).toBeVisible();
      await expect(explanation.getByText(/ghp_|postgres:\/\/.*@/)).toHaveCount(0);
    }
    if (id === 'S09') {
      await page.getByRole('radio', { name: /Jun/ }).click();
      await page.getByRole('textbox', { name: 'Decision reason' }).fill('Keep the approved route file from the reviewed index.');
      await page.getByRole('button', { name: 'Approve complete_merge' }).click();
      await expect(page.getByText(/Approved complete_merge by jun/)).toBeVisible();
      await page.getByRole('radio', { name: /Minji/ }).click();
      await page.getByRole('button', { name: 'Request isolated run' }).click();
      await expect(page.locator('#run').getByText('VERIFIED', { exact: true })).toBeVisible();
      await expect(page.locator('#run').getByText('worktree.conflicted: 1 → 0')).toBeVisible();
    }
  });
}

test('rejected facts stay withheld, consent can be revoked, and a human denial blocks recovery', async ({ page, request }) => {
  await openScenario(page, 'S07');
  await request.post(`http://127.0.0.1:${process.env.REVIEW_E2E_MODEL_PORT}/fixture/reject-next`);
  await explain(page);
  await expect(page.getByText('Explanation withheld (fail-closed)')).toBeVisible();
  await expect(page.locator('#explanation').getByText(/결제가 정상적으로 완료되었습니다/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Revoke consent' }).click();
  await expect(page.getByRole('button', { name: 'Generate explanation' })).toBeDisabled();
  await page.getByRole('radio', { name: /Jun/ }).click();
  await page.getByRole('textbox', { name: 'Decision reason' }).fill('Publisher has not authorized the final checkout copy.');
  await page.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(page.getByText(/Rejected by jun/)).toBeVisible();
  await page.getByRole('radio', { name: /Minji/ }).click();
  await page.getByRole('button', { name: 'Request isolated run' }).click();
  await expect(page.locator('#run').getByText('BLOCKED', { exact: true })).toBeVisible();
});

test('a human approval cannot bypass the conflict marker guard', async ({ page }) => {
  await openScenario(page, 'S04');
  await page.getByRole('radio', { name: /Jun/ }).click();
  await page.getByRole('textbox', { name: 'Decision reason' }).fill('Exercise the fixture with unresolved markers.');
  await page.getByRole('button', { name: 'Approve complete_merge' }).click();
  await expect(page.getByText(/Approved complete_merge by jun/)).toBeVisible();
  await page.getByRole('radio', { name: /Minji/ }).click();
  await page.getByRole('button', { name: 'Request isolated run' }).click();
  await expect(page.locator('#run').getByText('FAILED', { exact: true })).toBeVisible();
  await expect(page.locator('#run').getByText(/conflict markers remain/).first()).toBeVisible();
  await expect(page.locator('#run').getByText('git commit --no-edit', { exact: true })).toHaveCount(0);
});

test('withholds a grounded answer that omits the observed choice and shows both fallback actions', async ({ page, request }) => {
  await openScenario(page, 'S05');
  await request.post(`http://127.0.0.1:${process.env.REVIEW_E2E_MODEL_PORT}/fixture/omit-decision-next`);
  await explain(page);
  const explanation = page.locator('#explanation');
  await expect(explanation.getByText('Explanation withheld (fail-closed)')).toBeVisible();
  await expect(explanation.getByText(/chooseObserved: missing required scope/)).toBeVisible();
  await expect(explanation.getByText(/Compare the masked settings locally/)).toBeVisible();
  await expect(explanation.getByText(/Observed choices after inspection/)).toBeVisible();
});

test('imports a real CLI snapshot and leaves the original repository read-only', async ({ page }) => {
  const root = realpathSync(tmpdir());
  const repo = mkdtempSync(join(root, 'latchops-browser-import-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    git('init', '-b', 'main');
    git('config', 'user.name', 'LatchOps Fixture');
    git('config', 'user.email', 'fixture@example.test');
    git('config', 'commit.gpgsign', 'false');
    const path = join(repo, 'limits.env');
    writeFileSync(path, 'PORT=8080\n'); git('add', '--', 'limits.env'); git('commit', '-m', 'base');
    git('switch', '-c', 'incoming');
    writeFileSync(path, 'PORT=9090\n'); git('commit', '-am', 'incoming');
    git('switch', 'main');
    writeFileSync(path, 'PORT=8443\n'); git('commit', '-am', 'current');
    expect(() => git('merge', 'incoming')).toThrow();
    const head = git('rev-parse', 'HEAD');
    const index = git('ls-files', '-u');
    const snapshot = execFileSync(process.execPath, [resolve('../cli/dist/index.js'), 'snapshot'], { cwd: repo, encoding: 'utf8' });
    await page.goto('/review');
    await page.locator('textarea').fill(snapshot);
    await page.getByRole('button', { name: /Import snapshot/i }).click();
    await expect(page.getByRole('heading', { name: 'CLI snapshot import' })).toBeVisible();
    await expect(page.getByText('Imported CLI snapshots are review-only', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Request isolated run' })).toHaveCount(0);
    await expect(page.locator('#explanation').getByText(/8443.*9090/).first()).toBeVisible();
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(git('ls-files', '-u')).toBe(index);
  } finally {
    const resolved = realpathSync(repo);
    if (dirname(resolved) !== root || !basename(resolved).startsWith('latchops-browser-import-')) throw new Error('Unexpected test directory');
    rmSync(resolved, { recursive: true, force: true });
  }
});
