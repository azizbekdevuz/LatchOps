import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const stateFile = join(process.cwd(), 'e2e', '.auth-pg.json');

export default async function globalTeardown(): Promise<void> {
  try {
    const state = JSON.parse(readFileSync(stateFile, 'utf8')) as { databaseDir: string; port: number };
    const postgres = new EmbeddedPostgres({
      databaseDir: state.databaseDir,
      user: 'latchops',
      password: 'latchops',
      port: state.port,
      persistent: false,
    });
    await postgres.stop();
  } catch {
    // Setup may have failed before the database recorded its directory, or stop already ran.
  } finally {
    rmSync(stateFile, { force: true });
  }
}
