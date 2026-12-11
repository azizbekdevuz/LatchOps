import type { EvidenceItem } from './types';

export const FACT_SHEET_VERSION = 1 as const;

export type SidePresence = 'observed' | 'absent' | 'unknown';

export interface AssignmentChange {
  key: string;
  ours: string | null;
  theirs: string | null;
  /** Set by the v3 fact sheet. v1 leaves these unset and still renders a missing value as absent. */
  oursPresence?: SidePresence;
  theirsPresence?: SidePresence;
}

export interface ConflictFact {
  evidenceId: string;
  /** Snapshot path recorded on the evidence item, such as snapshot.unmergedFiles[deploy.env].conflictBlocks[0]. */
  source: string;
  path: string;
  lines: string | null;
  changes: AssignmentChange[];
}

export interface FactSheet {
  version: typeof FACT_SHEET_VERSION;
  branch: string | null;
  branchEvidenceId: string | null;
  mergeInProgress: boolean | null;
  mergeHead: string | null;
  operationEvidenceId: string | null;
  /** Name copied from the merge message. That message is repository text. */
  mergeMessageBranch: string | null;
  mergeMessageEvidenceId: string | null;
  conflictedPaths: string[];
  conflicts: ConflictFact[];
  /** Behavior the captured evidence does not establish. */
  unknown: string[];
}

const ASSIGN_LINE = /^([A-Z][A-Z0-9_]*)=(.*)$/;

export function parseAssignments(block: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of block.split('\n')) {
    const match = line.trim().match(ASSIGN_LINE);
    if (match) values.set(match[1], match[2].trim());
  }
  return values;
}

// A complete numeric TypeScript constant declaration is directly observable.
// Do not evaluate expressions, infer values, or accept a clipped declaration.
export function parseAssignmentsV3(block: string, path: string): Map<string, string> {
  const values = parseAssignments(block);
  if (!path.endsWith('.ts')) return values;
  for (const line of block.split('\n')) {
    const match = /^\s*export\s+const\s+([A-Z][A-Z0-9_]*)\s*=\s*(\d+)\s*;\s*$/.exec(line);
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

function parseConflict(text: string): { path: string | null; lines: string | null; ours: string; theirs: string } {
  const path = text.match(/^path=([^;\n]+)/m)?.[1]?.trim() ?? null;
  const lines = text.match(/\blines=(\d+-\d+)/)?.[1] ?? null;
  const oursMark = 'ours (HEAD, current branch):';
  const theirsMark = 'theirs (MERGE_HEAD, incoming branch):';
  const oursAt = text.indexOf(oursMark);
  const theirsAt = text.indexOf(theirsMark);
  if (oursAt < 0 || theirsAt < 0 || theirsAt < oursAt) return { path, lines, ours: '', theirs: '' };
  return {
    path,
    lines,
    ours: text.slice(oursAt + oursMark.length, theirsAt).trim(),
    theirs: text.slice(theirsAt + theirsMark.length).trim(),
  };
}

function sideFact(change: AssignmentChange, which: 'ours' | 'theirs'): string {
  const presence = which === 'ours' ? change.oursPresence : change.theirsPresence;
  const value = change[which];
  if (presence === 'unknown') return `${which}_presence=unknown`;
  if (presence === 'absent') return `${which}_presence=absent`;
  if (presence === 'observed') return `${which}=${value ?? ''}`;
  return `${which}=${value ?? 'absent'}`;
}

function differing(ours: Map<string, string>, theirs: Map<string, string>): AssignmentChange[] {
  const keys = [...new Set([...ours.keys(), ...theirs.keys()])].sort();
  return keys
    .filter((key) => ours.get(key) !== theirs.get(key))
    .map((key) => ({ key, ours: ours.get(key) ?? null, theirs: theirs.get(key) ?? null }));
}

/** Copy competing assignments out of conflict evidence. Values are not inferred. */
export function extractFacts(items: EvidenceItem[]): FactSheet {
  const worktree = items.find((item) => item.kind === 'worktree' && item.text.includes('conflicted_list='));
  const list = worktree?.text.match(/conflicted_list=([^\n;]*)/)?.[1]?.trim() ?? '';
  const conflictedPaths = list && list !== 'none' ? list.split(',').map((path) => path.trim()).filter(Boolean) : [];
  const operation = items.find((item) => item.kind === 'operation' && item.text.includes('merge_in_progress='));
  const mergeFlag = operation?.text.match(/merge_in_progress=(true|false)/)?.[1];
  const branch = items.find((item) => item.kind === 'branch' && item.text.includes('branch='));
  const message = items.find((item) => item.kind === 'operation' && item.text.includes('Merge branch'));
  const conflicts: ConflictFact[] = [];
  const unknown: string[] = [];

  for (const item of items.filter((entry) => entry.kind === 'conflict')) {
    const parsed = parseConflict(item.text);
    if (!parsed.path || !parsed.ours || !parsed.theirs) {
      unknown.push(`${item.id} does not contain both ours and theirs text, so the competing values are unknown`);
      continue;
    }
    conflicts.push({
      evidenceId: item.id,
      source: item.source,
      path: parsed.path,
      lines: parsed.lines,
      changes: differing(parseAssignments(parsed.ours), parseAssignments(parsed.theirs)),
    });
  }

  const seen = new Map<string, string>();
  for (const conflict of conflicts) {
    for (const change of conflict.changes) {
      const signature = `${change.ours ?? ''}|${change.theirs ?? ''}`;
      const prior = seen.get(change.key);
      if (prior !== undefined && prior !== signature) {
        unknown.push(`${change.key} has contradictory captured values across conflict items`);
      }
      seen.set(change.key, signature);
    }
  }

  const omitted = items
    .map((item) => item.text.match(/omitted_paths=(\d+)/)?.[1])
    .find((value) => value !== undefined && value !== '0');
  if (omitted) unknown.push('some unmerged paths were not captured, so this sheet is incomplete');
  if (conflicts.length === 0) unknown.push('no two-sided conflict hunk was captured');
  if (conflictedPaths.length > 0 && conflicts.length !== conflictedPaths.length) {
    unknown.push('the conflicted-path list and the captured hunks do not match, so coverage is uncertain');
  }
  unknown.push('the pre-merge base values are not in the conflict hunk, so the original assignment is unknown');
  unknown.push('which side should be kept is not decided by the evidence');

  return {
    version: FACT_SHEET_VERSION,
    branch: branch?.text.match(/branch=([^;]+)/)?.[1]?.trim() ?? null,
    branchEvidenceId: branch?.id ?? null,
    mergeInProgress: mergeFlag === undefined ? null : mergeFlag === 'true',
    mergeHead: operation?.text.match(/MERGE_HEAD=([^;\s]+)/)?.[1] ?? null,
    operationEvidenceId: operation?.id ?? null,
    mergeMessageBranch: message?.text.match(/Merge branch '([^']+)'/)?.[1] ?? null,
    mergeMessageEvidenceId: message?.id ?? null,
    conflictedPaths,
    conflicts,
    unknown,
  };
}

const TRUNCATION_MARK = /…\[(\d+) chars truncated\]|(?:^|\n)\.\.\. \[truncated\]\s*$/;
const METADATA_LINE = /^truncation_metadata ours=(truncated|complete) omitted_chars=\d+; theirs=(truncated|complete) omitted_chars=\d+\s*$/m;

export function conflictTruncation(text: string): { ours: boolean; theirs: boolean } {
  const meta = text.match(METADATA_LINE);
  const parsed = parseConflict(text.replace(METADATA_LINE, ''));
  return {
    ours: meta ? meta[1] === 'truncated' : TRUNCATION_MARK.test(parsed.ours),
    theirs: meta ? meta[2] === 'truncated' : TRUNCATION_MARK.test(parsed.theirs),
  };
}

function presenceFor(hasValue: boolean, truncated: boolean): SidePresence {
  if (hasValue) return 'observed';
  return truncated ? 'unknown' : 'absent';
}

/**
 * v3 fact sheet. A key missing from a truncated side is unknown.
 * v1 extractFacts is unchanged and may still render that gap as absent.
 */
export function extractFactsV3(items: EvidenceItem[]): FactSheet {
  const sheet = extractFacts(items);
  let sawTruncation = false;
  const conflicts = sheet.conflicts.map((conflict) => {
    const item = items.find((entry) => entry.id === conflict.evidenceId);
    if (!item) return conflict;
    const truncation = conflictTruncation(item.text);
    if (truncation.ours || truncation.theirs) sawTruncation = true;
    const parsed = parseConflict(item.text.replace(METADATA_LINE, ''));
    const ours = parseAssignmentsV3(parsed.ours, conflict.path);
    const theirs = parseAssignmentsV3(parsed.theirs, conflict.path);
    const keys = [...new Set([...ours.keys(), ...theirs.keys()])].sort();
    const changes: AssignmentChange[] = [];
    for (const key of keys) {
      const oursPresence = presenceFor(ours.has(key), truncation.ours);
      const theirsPresence = presenceFor(theirs.has(key), truncation.theirs);
      if (oursPresence === 'observed' && theirsPresence === 'observed' && ours.get(key) === theirs.get(key)) continue;
      changes.push({
        key,
        ours: oursPresence === 'observed' ? ours.get(key) ?? null : null,
        theirs: theirsPresence === 'observed' ? theirs.get(key) ?? null : null,
        oursPresence,
        theirsPresence,
      });
    }
    return { ...conflict, changes };
  });
  const unknown = sawTruncation
    ? ['a key missing on a truncated side is unknown, not absent', ...sheet.unknown]
    : sheet.unknown;
  return { ...sheet, conflicts, unknown };
}

/** Text for the prompt. Every assignment is copied from an evidence item named on the line. */
export function renderFactSheet(sheet: FactSheet, options?: { includeSpan?: boolean }): string {
  const includeSpan = options?.includeSpan !== false;
  const lines = [
    `fact_sheet version=${sheet.version}`,
    `branch=${sheet.branch ?? 'unknown'} evidence=${sheet.branchEvidenceId ?? 'none'}`,
    `merge_in_progress=${sheet.mergeInProgress === null ? 'unknown' : String(sheet.mergeInProgress)} evidence=${sheet.operationEvidenceId ?? 'none'} MERGE_HEAD=${sheet.mergeHead ?? 'unknown'}`,
    `merge_message_branch=${sheet.mergeMessageBranch ?? 'unknown'} evidence=${sheet.mergeMessageEvidenceId ?? 'none'}`,
    `conflicted_paths=${sheet.conflictedPaths.join(', ') || 'unknown'}`,
  ];
  for (const conflict of sheet.conflicts) {
    const span = includeSpan ? ` span="${conflict.evidenceId} ${conflict.source}"` : '';
    const where = `${conflict.evidenceId} source=${conflict.source} lines=${conflict.lines ?? 'unknown'} path=${conflict.path}${span}`;
    if (conflict.changes.length === 0) {
      lines.push(`${where}; no KEY=VALUE differences were parsed`);
      continue;
    }
    for (const change of conflict.changes) {
      lines.push(`${where} key=${change.key} ${sideFact(change, 'ours')} ${sideFact(change, 'theirs')}`);
    }
  }
  for (const gap of sheet.unknown) lines.push(`unknown: ${gap}`);
  return lines.join('\n');
}

/** Keys whose two sides differ. */
export function changedKeyNames(sheet: FactSheet): string[] {
  return [...new Set(sheet.conflicts.flatMap((conflict) => conflict.changes.map((change) => change.key)))].sort();
}

/** Evidence ids named by the sheet. A prompt may include a sheet only for ids it actually retrieved. */
export function factSheetEvidenceIds(sheet: FactSheet): string[] {
  const ids = [sheet.branchEvidenceId, sheet.operationEvidenceId, sheet.mergeMessageEvidenceId, ...sheet.conflicts.map((conflict) => conflict.evidenceId)];
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

export interface ConflictSides {
  evidenceId: string;
  source: string;
  path: string;
  ours: Map<string, string>;
  theirs: Map<string, string>;
}

/** Every KEY=VALUE on each side, including keys whose values match. */
export function conflictSides(items: EvidenceItem[], pipeline?: 3): ConflictSides[] {
  const sides: ConflictSides[] = [];
  for (const item of items.filter((entry) => entry.kind === 'conflict')) {
    const parsed = parseConflict(item.text);
    if (!parsed.path || !parsed.ours || !parsed.theirs) continue;
    sides.push({
      evidenceId: item.id,
      source: item.source,
      path: parsed.path,
      ours: pipeline === 3 ? parseAssignmentsV3(parsed.ours, parsed.path) : parseAssignments(parsed.ours),
      theirs: pipeline === 3 ? parseAssignmentsV3(parsed.theirs, parsed.path) : parseAssignments(parsed.theirs),
    });
  }
  return sides;
}
