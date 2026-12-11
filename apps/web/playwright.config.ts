import { defineConfig, devices } from '@playwright/test';

const webPort = Number(process.env.AUTH_E2E_WEB_PORT);
const pgPort = Number(process.env.AUTH_E2E_PG_PORT);
if (!webPort || !pgPort || !process.env.AUTH_E2E_REVIEW_DATABASE_URL) {
  throw new Error('Start the auth browser test with pnpm test:auth-origin so it can reserve free ports');
}

const databaseUrl = process.env.AUTH_E2E_DATABASE_URL ?? `postgresql://latchops:latchops@127.0.0.1:${pgPort}/latchops_auth_test`;
const modelPort = Number(process.env.REVIEW_E2E_MODEL_PORT);

export default defineConfig({
  testDir: './e2e',
  timeout: 100_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.AUTH_E2E_CHANNEL } }],
  webServer: [{
    command: 'node e2e/review-model.mjs',
    url: `http://127.0.0.1:${modelPort}/api/tags`,
    reuseExistingServer: false,
  }, {
    command: `node node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${webPort}`,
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
      REVIEW_LOCAL_ENABLED: 'true',
      REVIEW_DATABASE_URL: process.env.AUTH_E2E_REVIEW_DATABASE_URL,
      REVIEW_ACTORS: '',
      REVIEW_MODEL_PROVIDER: 'ollama',
      REVIEW_OLLAMA_URL: `http://127.0.0.1:${modelPort}`,
      REVIEW_OLLAMA_MODEL: 'offline-review-fixture',
    },
  }],
});
