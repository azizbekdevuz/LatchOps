import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const pgPort = Number(process.env.AUTH_E2E_PG_PORT);
const databaseUrl = process.env.AUTH_E2E_DATABASE_URL ?? `postgresql://latchops:latchops@127.0.0.1:${pgPort}/latchops_auth_test`;

export default async function globalSetup() {
  const postgres = process.env.AUTH_E2E_DATABASE_URL ? null : new EmbeddedPostgres({
    databaseDir: mkdtempSync(join(tmpdir(), 'latchops-auth-pg-')),
    user: 'latchops',
    password: 'latchops',
    port: pgPort,
    persistent: false,
  });
  try {
    if (postgres) {
      await postgres.initialise();
      await postgres.start();
      await postgres.createDatabase('latchops_auth_test');
    }
    const prismaCli = createRequire(join(process.cwd(), 'package.json')).resolve('prisma/build/index.js');
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
      timeout: 90_000,
    });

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
    await postgres?.stop();
    throw error;
  }
  return async () => { await postgres?.stop(); };
}
