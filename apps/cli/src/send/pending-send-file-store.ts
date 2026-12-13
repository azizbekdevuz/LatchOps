import fs from 'node:fs/promises';
import { pendingPayloadsDir, pendingSendsLockPath } from './paths.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureStateDir(stateDir: string): Promise<void> {
  await fs.mkdir(pendingPayloadsDir(stateDir), { recursive: true, mode: 0o700 });
  await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
  try {
    await fs.chmod(stateDir, 0o700);
    await fs.chmod(pendingPayloadsDir(stateDir), 0o700);
  } catch {
    // Windows may not support chmod semantics
  }
}

export async function withStoreLock<T>(stateDir: string, fn: () => Promise<T>): Promise<T> {
  const lockPath = pendingSendsLockPath(stateDir);
  await ensureStateDir(stateDir);
  for (let attempt = 0; attempt < 30; attempt++) {
    let fd: Awaited<ReturnType<typeof fs.open>>;
    try {
      fd = await fs.open(lockPath, 'wx');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Windows can report EPERM while a previous owner is deleting the lock.
      const windowsPendingDelete = process.platform === 'win32' && code === 'EPERM';
      if (code !== 'EEXIST' && (!windowsPendingDelete || attempt === 29)) throw error;
      await sleep(25 + Math.floor(Math.random() * 25));
      continue;
    }
    try {
      await fd.close();
      return await fn();
    } finally {
      await fs.unlink(lockPath).catch(() => {});
    }
  }
  throw new Error('Timed out acquiring pending-send state lock');
}

/** Replace the destination only after the private temporary file is complete. */
export async function writePrivateFileAtomic(filePath: string, contents: string): Promise<void> {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, contents, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(tmp, filePath);
  try {
    await fs.chmod(filePath, 0o600);
  } catch {
    // Windows may not support chmod semantics.
  }
}
