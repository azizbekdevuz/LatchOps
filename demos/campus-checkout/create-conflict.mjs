import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = mkdtempSync(join(tmpdir(), 'latchops-campus-checkout-'));

function git(...args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function writeLimit(amount) {
  writeFileSync(join(repo, 'src', 'limits.mjs'), `export const MAX_AMOUNT = ${amount};\n`);
}

const checkoutExample = "import { canPay } from './src/checkout.mjs'; console.log('3000:', canPay(3000), '| 5500:', canPay(5500));";
function runCheckout() {
  return execFileSync(process.execPath, ['--input-type=module', '-e', checkoutExample], { cwd: repo, encoding: 'utf8' }).trim();
}

git('init', '-b', 'main');
git('config', 'user.name', 'LatchOps sample');
git('config', 'user.email', 'fixture@example.test');
git('config', 'commit.gpgsign', 'false');
mkdirSync(join(repo, 'src'));
writeFileSync(join(repo, 'src', 'checkout.mjs'),
  "import { MAX_AMOUNT } from './limits.mjs';\nexport const canPay = (amount) => Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT;\n");
writeLimit(1000);
git('add', '--', 'src');
git('commit', '-m', 'Add campus checkout and base payment cap');

git('switch', '-c', 'release/payment-sandbox');
writeLimit(2500);
git('commit', '-am', 'Limit sandbox orders to 2500');
const incoming = runCheckout();
assert.equal(incoming, '3000: false | 5500: false');

git('switch', 'main');
writeLimit(5000);
git('commit', '-am', 'Allow campus orders up to 5000');
const current = runCheckout();
assert.equal(current, '3000: true | 5500: false');

const merge = spawnSync('git', ['merge', '--no-edit', 'release/payment-sandbox'], { cwd: repo, encoding: 'utf8' });
assert.equal(merge.status, 1, merge.stderr);
const status = git('status', '--short');
assert.equal(status, 'UU src/limits.mjs');

console.log(`Campus Checkout repository: ${repo}`);
console.log(`main: ${current}\nrelease/payment-sandbox: ${incoming}`);
console.log(status);
