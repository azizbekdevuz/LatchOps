import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '-H', '127.0.0.1'], {
  stdio: 'inherit',
  env: { ...process.env, REVIEW_LOCAL_ENABLED: 'true' },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
