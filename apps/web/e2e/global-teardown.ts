import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const stateFile = join(process.cwd(), 'e2e', '.auth-pg-dir');

export default async function globalTeardown(): Promise<void> {
  const databaseDir = readFileSync(stateFile, 'utf8').trim();
  const postgres = new EmbeddedPostgres({
    databaseDir,
    user: 'latchops',
    password: 'latchops',
    port: 54329,
    persistent: false,
  });
  await postgres.stop();
  rmSync(stateFile, { force: true });
}
