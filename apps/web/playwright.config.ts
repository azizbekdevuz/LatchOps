import { defineConfig, devices } from '@playwright/test';

const port = 3021;
const databaseUrl = 'postgresql://latchops:latchops@127.0.0.1:54329/latchops_auth_test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm exec next start -H 127.0.0.1 -p ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      PORT: String(port),
      AUTH_URL: 'http://localhost:3000',
      AUTH_SECRET: 'latchops-auth-origin-test-secret-32',
      DATABASE_URL: databaseUrl,
      NEXTAUTH_URL: 'http://localhost:3000',
    },
  },
});
