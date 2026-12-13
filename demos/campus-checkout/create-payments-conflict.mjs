import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = mkdtempSync(join(tmpdir(), 'latchops-campus-payments-'));
const git = (...args) => execFileSync('git', args, {
  cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
const config = (provider, retries, timeout) =>
  `provider: ${provider}\nretries: ${retries}\ntimeout_ms: ${timeout}\n`;
function writeSettings(provider, retries, timeout, cap) {
  writeFileSync(join(repo, 'config/payments.yaml'), config(provider, retries, timeout));
  writeFileSync(join(repo, 'src/limits.ts'), `export const MAX_AMOUNT = ${cap};\n`);
}
const check = `import { readFileSync } from 'node:fs';
import { MAX_AMOUNT } from './src/limits.ts';
const settings = Object.fromEntries(readFileSync('config/payments.yaml', 'utf8')
  .trim().split('\\n').map(line => line.split(': ')));
const amount = Number(process.argv[2]);
const responseMs = Number(process.argv[3]);
const verdict = amount > MAX_AMOUNT ? 'over-limit'
  : responseMs > Number(settings.timeout_ms) ? 'timeout' : 'pass';
console.log([settings.provider, settings.retries, verdict].join(' | '));
`;
function checkCheckout() {
  const run = (amount, delay) => execFileSync(process.execPath,
    ['--disable-warning=ExperimentalWarning', 'check.mjs', String(amount), String(delay)],
    { cwd: repo, encoding: 'utf8' }).trim();
  return [run(3000, 0), run(2000, 3000)];
}
git('init', '-b', 'main');
git('config', 'user.name', 'Campus Checkout Demo');
git('config', 'user.email', 'fixture@example.test');
git('config', 'commit.gpgsign', 'false');
mkdirSync(join(repo, 'src'));
mkdirSync(join(repo, 'config'));
writeFileSync(join(repo, 'check.mjs'), check);
writeSettings('mock', 1, 2000, 1000);
git('add', '.');
git('commit', '-m', 'Add campus checkout with simulated payment checks');
git('switch', '-c', 'release/payments-v2');
writeSettings('stripe-sandbox', 1, 4000, 2500);
git('commit', '-am', 'Switch test provider and increase the timeout');
assert.deepEqual(checkCheckout(), ['stripe-sandbox | 1 | over-limit', 'stripe-sandbox | 1 | pass']);
git('switch', 'main');
writeSettings('mock', 3, 2000, 5000);
git('commit', '-am', 'Keep local payments and raise the checkout and retry limits');
assert.deepEqual(checkCheckout(), ['mock | 3 | pass', 'mock | 3 | timeout']);
const merge = spawnSync('git', ['merge', '--no-edit', 'release/payments-v2'], { cwd: repo, encoding: 'utf8' });
assert.equal(merge.status, 1, merge.stderr);
assert.equal(git('status', '--short'), 'UU config/payments.yaml\nUU src/limits.ts');
console.log(repo);
