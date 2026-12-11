import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/review-client';

function defaultUrl(): string {
  const dir = join(process.cwd(), '.review-data');
  mkdirSync(dir, { recursive: true });
  return `file:${join(dir, 'review.db').replace(/\\/g, '/')}`;
}

const globalForReview = globalThis as unknown as {
  reviewDb?: PrismaClient;
  reviewDbReady?: Promise<void>;
};

const MIGRATIONS = ['0001_init', '0002_execution_attempt', '0003_attempt_lease', '0004_hosted_review'] as const;

function migrationStatements(id: string): string[] {
  const path = join(process.cwd(), 'prisma', 'review-migrations', `${id}.sql`);
  return readFileSync(path, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
}

async function ensureSchema(db: PrismaClient): Promise<void> {
  await db.$executeRawUnsafe(
    'CREATE TABLE IF NOT EXISTS "_review_migration" ("id" TEXT NOT NULL PRIMARY KEY, "appliedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  );
  for (const id of MIGRATIONS) {
    const applied = await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM "_review_migration" WHERE id = ${id}`;
    if (applied.length > 0) continue;
    if (id === '0001_init') {
      const existing = await db.$queryRawUnsafe<Array<{ name: string }>>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='ReviewIncident'",
      );
      if (existing.length > 0) {
        await db.$executeRaw`INSERT INTO "_review_migration" ("id") VALUES (${id})`;
        continue;
      }
    }
    const statements = migrationStatements(id);
    await db.$transaction(async (tx) => {
      for (const statement of statements) await tx.$executeRawUnsafe(statement);
      await tx.$executeRaw`INSERT INTO "_review_migration" ("id") VALUES (${id})`;
    });
  }
}

/** Local SQLite client. Creates tables on first use so setup is one command. */
export async function reviewDb(): Promise<PrismaClient> {
  if (!process.env.REVIEW_DATABASE_URL) process.env.REVIEW_DATABASE_URL = defaultUrl();
  if (!globalForReview.reviewDb) {
    globalForReview.reviewDb = new PrismaClient({ datasourceUrl: process.env.REVIEW_DATABASE_URL });
  }
  const db = globalForReview.reviewDb;
  if (!globalForReview.reviewDbReady) {
    globalForReview.reviewDbReady = ensureSchema(db).catch((error) => {
      globalForReview.reviewDbReady = undefined;
      throw error;
    });
  }
  await globalForReview.reviewDbReady;
  return db;
}

/** Test helper: point at a different database file. */
export async function resetReviewDbForTests(url: string): Promise<PrismaClient> {
  if (globalForReview.reviewDb) await globalForReview.reviewDb.$disconnect();
  globalForReview.reviewDb = undefined;
  globalForReview.reviewDbReady = undefined;
  process.env.REVIEW_DATABASE_URL = url;
  return reviewDb();
}
