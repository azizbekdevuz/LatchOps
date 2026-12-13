import type { ChangedSignalV1, RepoSignalsV1 } from '@latchops/schema';
import { resolveSignalField } from './signal-checks.js';

/** Signal fields compared to describe what changed between before and after. */
const TRACKED_FIELDS = [
  'state',
  'branch.isDetached',
  'branch.name',
  'branch.oid',
  'worktree.isDirty',
  'worktree.staged',
  'worktree.modified',
  'worktree.untracked',
  'worktree.conflicted',
  'operations.merge',
  'operations.rebase',
  'operations.cherryPick',
  'operations.revert',
  'operations.bisect',
] as const;

export function diffSignals(before: RepoSignalsV1, after: RepoSignalsV1): ChangedSignalV1[] {
  const changed: ChangedSignalV1[] = [];
  for (const field of TRACKED_FIELDS) {
    const b = resolveSignalField(before, field);
    const a = resolveSignalField(after, field);
    if (!Object.is(b, a)) {
      changed.push({ field, before: b, after: a });
    }
  }
  return changed;
}

