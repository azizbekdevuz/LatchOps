import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const pgPort = Number(process.env.AUTH_E2E_PG_PORT);
const databaseUrl = `postgresql://latchops:latchops@127.0.0.1:${pgPort}/latchops_auth_test`;
const stateFile = join(process.cwd(), 'e2e', '.auth-pg.json');

export default async function globalSetup(): Promise<void> {
  if (!pgPort) throw new Error('AUTH_E2E_PG_PORT is missing');
  const databaseDir = mkdtempSync(join(tmpdir(), 'latchops-auth-pg-'));
  const postgres = new EmbeddedPostgres({
    databaseDir,
    user: 'latchops',
    password: 'latchops',
    port: pgPort,
    persistent: false,
  });
  try {
    await postgres.initialise();
    await postgres.start();
    writeFileSync(stateFile, JSON.stringify({ databaseDir, port: pgPort }), 'utf8');
    await postgres.createDatabase('latchops_auth_test');

    const pushed = spawnSync('pnpm', ['exec', 'prisma', 'db', 'push', '--skip-generate', '--accept-data-loss'], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
      shell: true,
    });
    if (pushed.status !== 0) throw new Error('prisma db push failed for the disposable auth database');

    const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
    try {
      await prisma.user.create({
        data: {
          email: 'auth-origin-test@example.com',
          name: 'Auth Origin Test',
          password: await bcrypt.hash('latchops-auth-origin-test', 12),
        },
      });
    } finally {
      await prisma.$disconnect();
    }
  } catch (error) {
    await postgres.stop().catch(() => undefined);
    throw error;
  }
}
