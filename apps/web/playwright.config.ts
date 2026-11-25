import { defineConfig, devices } from '@playwright/test';

const webPort = Number(process.env.AUTH_E2E_WEB_PORT);
const pgPort = Number(process.env.AUTH_E2E_PG_PORT);
if (!webPort || !pgPort) {
  throw new Error('Start the auth browser test with pnpm test:auth-origin so it can reserve free ports');
}

const databaseUrl = `postgresql://latchops:latchops@127.0.0.1:${pgPort}/latchops_auth_test`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm exec next start -H 127.0.0.1 -p ${webPort}`,
    url: `http://127.0.0.1:${webPort}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      PORT: String(webPort),
      AUTH_URL: 'http://localhost:3000',
      AUTH_SECRET: 'latchops-auth-origin-test-secret-32',
      AUTH_ALLOW_DYNAMIC_LOOPBACK: 'true',
      DATABASE_URL: databaseUrl,
      NEXTAUTH_URL: 'http://localhost:3000',
    },
  },
});
