import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const databaseUrl = 'postgresql://latchops:latchops@127.0.0.1:54329/latchops_auth_test';
const stateFile = join(process.cwd(), 'e2e', '.auth-pg-dir');

export default async function globalSetup(): Promise<void> {
  const databaseDir = mkdtempSync(join(tmpdir(), 'latchops-auth-pg-'));
  const postgres = new EmbeddedPostgres({
    databaseDir,
    user: 'latchops',
    password: 'latchops',
    port: 54329,
    persistent: false,
  });
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase('latchops_auth_test');
  writeFileSync(stateFile, databaseDir, 'utf8');

  const pushed = spawnSync('pnpm', ['exec', 'prisma', 'db', 'push', '--skip-generate', '--accept-data-loss'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
    shell: true,
  });
  if (pushed.status !== 0) throw new Error('prisma db push failed for the disposable auth database');

  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  await prisma.user.create({
    data: {
      email: 'auth-origin-test@example.com',
      name: 'Auth Origin Test',
      password: await bcrypt.hash('latchops-auth-origin-test', 12),
    },
  });
  await prisma.$disconnect();
}
