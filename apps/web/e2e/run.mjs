import { createServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

const browserArgs = process.argv.slice(2);
if (browserArgs[0] === '--') browserArgs.shift();
if (process.platform === 'win32' && !process.env.AUTH_E2E_DATABASE_URL) {
  const child = spawnSync(process.execPath, ['scripts/test-integration-windows.mjs', '--browser', ...browserArgs], { stdio: 'inherit' });
  process.exit(child.status ?? 1);
}

const webPort = await reservePort();
const pgPort = await reservePort();
const modelPort = await reservePort();
const scratch = process.env.AUTH_E2E_REVIEW_DATABASE_URL ? null : mkdtempSync(join(tmpdir(), 'latchops-browser-sqlite-'));
const reviewUrl = scratch ? 'file:' + join(scratch, 'review.db').replace(/\\/g, '/') : process.env.AUTH_E2E_REVIEW_DATABASE_URL;
const require = createRequire(import.meta.url);
const child = spawn(process.execPath, [require.resolve('@playwright/test/cli'), 'test', ...browserArgs], {
  stdio: 'inherit',
  env: {
    ...process.env,
    AUTH_E2E_WEB_PORT: String(webPort),
    AUTH_E2E_PG_PORT: String(pgPort),
    REVIEW_E2E_MODEL_PORT: String(modelPort),
    AUTH_E2E_REVIEW_DATABASE_URL: reviewUrl,
  },
});

child.on('exit', (code) => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  process.exit(code ?? 1);
});
