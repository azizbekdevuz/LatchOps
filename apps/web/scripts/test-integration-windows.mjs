import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('This wrapper uses the installed Windows x64 PostgreSQL binaries');
}

const require = createRequire(import.meta.url);
const embeddedRequire = createRequire(require.resolve('embedded-postgres'));
const { initdb, pg_ctl: pgCtl } = await import(pathToFileURL(embeddedRequire.resolve('@embedded-postgres/windows-x64')).href);
const webRoot = fileURLToPath(new URL('../', import.meta.url));
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close((error) => error ? reject(error) : resolve(port));
  });
});

const tempRoot = realpathSync(tmpdir());
const scratch = mkdtempSync(join(tempRoot, 'latchops-integration-pg-'));
const data = join(scratch, 'cluster');
const passwordFile = join(scratch, 'password');
const password = randomBytes(24).toString('hex');
const run = (program, args, { env = process.env, timeout = 45_000 } = {}) => execFileSync(program, args, {
  cwd: webRoot, env, stdio: 'inherit', timeout, windowsHide: true,
});

let startAttempted = false;
try {
  writeFileSync(passwordFile, password + '\n', { flag: 'wx' });
  run(initdb, ['-D', data, '-U', 'latchops', '--auth=scram-sha-256', '--pwfile=' + passwordFile, '--locale=C', '--encoding=UTF8']);
  rmSync(passwordFile);
  startAttempted = true;
  run(pgCtl, ['start', '-D', data, '-w', '-t', '20', '-l', join(scratch, 'postgres.log'),
    '-o', `-h 127.0.0.1 -p ${port}`]);
  const url = `postgresql://latchops:${password}@127.0.0.1:${port}/postgres`;
  const browserFlag = process.argv.indexOf('--browser');
  const browser = browserFlag !== -1;
  const args = browser ? ['e2e/run.mjs', ...process.argv.slice(browserFlag + 1)] : [
    join(dirname(require.resolve('vitest/package.json')), require('vitest/package.json').bin.vitest),
    'run', '--config', 'vitest.integration.config.ts',
  ];
  run(process.execPath, args, {
    env: { ...process.env, TEST_DATABASE_URL: url, DATABASE_URL: url,
      ...(browser ? { AUTH_E2E_DATABASE_URL: url, AUTH_E2E_REVIEW_DATABASE_URL: 'file:' + join(scratch, 'review.db').replace(/\\/g, '/') } : {}) },
    timeout: browser ? 600_000 : 300_000,
  });
} finally {
  const status = () => spawnSync(pgCtl, ['status', '-D', data], { timeout: 10_000, windowsHide: true }).status;
  if (startAttempted) {
    if (status() === 0) {
      run(pgCtl, ['stop', '-D', data, '-m', 'fast', '-w', '-t', '60'], { timeout: 75_000 });
    }
    if (status() !== 3) throw new Error('Could not verify disposable PostgreSQL shutdown. Inspect ' + scratch);
  }
  const resolved = realpathSync(scratch);
  if (dirname(resolved) !== tempRoot || !basename(resolved).startsWith('latchops-integration-pg-')) {
    throw new Error('Unexpected disposable cluster path: ' + resolved);
  }
  rmSync(resolved, { recursive: true, maxRetries: 6, retryDelay: 250 });
  console.log('Disposable PostgreSQL stopped and temporary cluster removed.');
}
