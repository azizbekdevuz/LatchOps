import { hashValue } from './canonical';
import { conflictTruncation, extractFacts, parseAssignmentsV3 } from './facts';
import { detectSecrets } from './redact';
import type { EvidenceItem } from './types';

export interface FactSourceSpan {
  evidenceId: string;
  source: string;
  /** Half-open UTF-16 offsets into the retained redacted evidence text. */
  start: number;
  end: number;
}

export interface SideCoverage {
  status: 'complete' | 'truncated';
  omittedChars: number | null;
  /** Absence is supported only when the complete side was understood by the narrow parser. */
  fullyParsed: boolean;
  span: FactSourceSpan;
}

export type AssignmentSide =
  | { presence: 'observed'; value: string; span: FactSourceSpan }
  | { presence: 'absent' | 'unknown' | 'masked'; span: FactSourceSpan };

interface FactOrigin {
  id: string;
  evidenceId: string;
}

export interface HunkFact extends FactOrigin {
  kind: 'hunk';
  path: string;
  /** Captured hunk identifier and line range, not a range in either parent. */
  hunk: string;
  lines: string;
  sides: { ours: SideCoverage; theirs: SideCoverage };
}

export interface AssignmentFact extends FactOrigin {
  kind: 'assignment';
  hunkId: string;
  path: string;
  key: string;
  ours: AssignmentSide;
  theirs: AssignmentSide;
}

export interface BranchFact extends FactOrigin {
  kind: 'branch';
  side: 'ours' | 'theirs';
  name: string;
  provenance: 'current-branch-signal' | 'prepared-merge-message';
  span: FactSourceSpan;
}

export interface TextDifferenceFact extends FactOrigin {
  kind: 'text-difference';
  path: string;
  hunkId: string;
  ours: { presence: 'observed'; excerpt: string; span: FactSourceSpan };
  theirs: { presence: 'observed'; excerpt: string; span: FactSourceSpan };
}

export interface MarkerlessFact extends FactOrigin {
  kind: 'markerless';
  path: string;
  span: FactSourceSpan;
  content: 'unknown';
  stages: Record<'base' | 'ours' | 'theirs', { presence: 'observed' | 'absent' | 'unknown'; span: FactSourceSpan }>;
}

export interface CaptureGapFact extends FactOrigin {
  kind: 'capture-gap';
  captured: number;
  total: number;
  omittedPaths: number;
  omittedBlocks: number;
  omittedContent: 'unknown';
  span: FactSourceSpan;
}

export type StructuredGitFact = HunkFact | AssignmentFact | BranchFact | TextDifferenceFact | MarkerlessFact | CaptureGapFact;

const OURS = '\nours (HEAD, current branch):\n';
const THEIRS = '\ntheirs (MERGE_HEAD, incoming branch):\n';
const META = /\ntruncation_metadata ours=(?:truncated|complete) omitted_chars=(\d+); theirs=(?:truncated|complete) omitted_chars=(\d+)$/;
const CLIP = /…\[(\d+) chars truncated\]$/;

function span(item: EvidenceItem, start = 0, end = item.text.length): FactSourceSpan {
  return { evidenceId: item.id, source: item.source, start, end };
}

const ENV_PROFILE = /(?:^|\/)(?:\.env\.[\w.-]+|[^/]+\.env\.[\w.-]+)$/;
const PUBLIC_ENV_HOST = /^(?:DB_HOST|DATABASE_HOST)$/;
const PUBLIC_ENV_NUMBER = /^(?:DB_POOL|PORT|REPLICAS|TIMEOUT_MS)$/;

function assignment(line: string, path: string, revised: boolean): [string, string] | undefined {
  if (revised && ENV_PROFILE.test(path)) {
    const pair = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!pair) return;
    const [, key, value] = pair;
    const observable = (PUBLIC_ENV_HOST.test(key) && /^[a-z0-9][a-z0-9.-]{0,127}$/i.test(value))
      || (PUBLIC_ENV_NUMBER.test(key) && /^\d{1,10}$/.test(value));
    // Unrecognized profile values stay unknown even when a redactor did not recognize them.
    return [key, observable || value.includes('[REDACTED') ? value : '[UNSUPPORTED]'];
  }
  if (/\.ya?ml$/.test(path)) {
    // S03 flat, unquoted scalars only. Preserve the literal spelling.
    const match = /^([A-Za-z_][\w-]*): +([A-Za-z0-9_-]+)$/.exec(line);
    return match ? [match[1], match[2]] : undefined;
  }
  if (path.endsWith('.ts') && !/^\s*export\s+const\s+[A-Z][A-Z0-9_]*\s*=\s*\d+\s*;\s*$/.test(line)) return;
  if (path.endsWith('.env') || path.endsWith('.ts')) {
    return parseAssignmentsV3(line, path).entries().next().value;
  }
}

function readSide(item: EvidenceItem, path: string, start: number, end: number, truncated: boolean, omitted: number | null, revised: boolean) {
  const body = item.text.slice(start, end);
  const marker = CLIP.exec(body);
  truncated ||= marker !== null;
  // The terminal line can end mid-value even if its visible prefix looks valid.
  const clipped = marker ? body.slice(0, marker.index) : body;
  const readable = truncated ? clipped.slice(0, clipped.lastIndexOf('\n') + 1) : clipped;
  const values = new Map<string, AssignmentSide>();
  let fullyParsed = !truncated;
  let offset = start;
  for (const line of readable.split('\n')) {
    if (line.trim()) {
      const pair = assignment(line, path, revised);
      if (!pair) fullyParsed = false;
      else {
        const [key, value] = pair;
        const lineSpan = span(item, offset, offset + line.length);
        if (values.has(key) || value.includes('[REDACTED') || (revised && value === '[UNSUPPORTED]')) {
          fullyParsed = false;
          values.set(key, { presence: revised && !values.has(key) && value.includes('[REDACTED') ? 'masked' : 'unknown', span: lineSpan });
        } else {
          values.set(key, { presence: 'observed', value, span: lineSpan });
        }
      }
    }
    offset += line.length + 1;
  }
  // A multiline TypeScript comment or template can contain a declaration-shaped
  // line that is not code. This prototype only understands declaration-only sides.
  if (path.endsWith('.ts') && (!fullyParsed || /[/*\x60]/.test(readable))) {
    for (const [key, value] of values) values.set(key, { presence: 'unknown', span: value.span });
    fullyParsed = false;
  }
  const coverage: SideCoverage = {
    status: truncated ? 'truncated' : 'complete',
    omittedChars: omitted ?? (marker ? Number(marker[1]) : truncated ? null : 0),
    fullyParsed,
    span: span(item, start, end),
  };
  return { coverage, values };
}

function conflictFacts(item: EvidenceItem, id: (item: EvidenceItem, key: string) => string, revised: boolean): StructuredGitFact[] {
  const header = /^path=([^;\n]+); block=(\d+); lines=(\d+-\d+)/.exec(item.text);
  if (!header || !item.text.slice(header[0].length).startsWith(OURS)) {
    const match = revised && /^path=([^;\n]+); no conflict-marker blocks found(?: \(likely a modify\/delete or binary conflict\))?(?:\nindex stages \(porcelain v2\): (observed|absent|unknown), (observed|absent|unknown), (observed|absent|unknown))?$/.exec(item.text);
    if (!match || item.source !== 'snapshot.unmergedFiles[' + match[1] + ']') return [];
    const stage = (index: number): MarkerlessFact['stages']['base'] => {
      const presence = match[index] as MarkerlessFact['stages']['base']['presence'] | undefined;
      return { presence: presence ?? 'unknown', span: span(item, presence ? item.text.indexOf('\n') + 1 : 0) };
    };
    return [{ id: id(item, 'markerless'), kind: 'markerless', evidenceId: item.id, path: match[1], span: span(item),
      content: 'unknown', stages: { base: stage(2), ours: stage(3), theirs: stage(4) } }];
  }
  const [, path, hunk, lines] = header;
  const oursStart = header[0].length + OURS.length;
  const boundary = item.text.indexOf(THEIRS, oursStart - 1);
  if (boundary < 0 || item.text.indexOf(THEIRS, boundary + THEIRS.length) >= 0 || item.text.includes(OURS, oursStart - 1)) return [];
  const meta = META.exec(item.text);
  const truncation = conflictTruncation(item.text);
  const ours = readSide(item, path, oursStart, Math.max(oursStart, boundary), truncation.ours, meta ? Number(meta[1]) : null, revised);
  const theirs = readSide(item, path, boundary + THEIRS.length, meta?.index ?? item.text.length, truncation.theirs, meta ? Number(meta[2]) : null, revised);
  const hunkId = id(item, 'hunk');
  const origin = { evidenceId: item.id };
  const result: StructuredGitFact[] = [
    { ...origin, id: hunkId, kind: 'hunk', path, hunk, lines, sides: { ours: ours.coverage, theirs: theirs.coverage } },
  ];
  const keys = [...new Set([...ours.values.keys(), ...theirs.values.keys()])].sort();
  const read = (side: typeof ours, key: string): AssignmentSide => side.values.get(key) ?? {
    presence: side.coverage.fullyParsed ? 'absent' : 'unknown', span: side.coverage.span,
  };
  for (const key of keys) {
    result.push({ ...origin, id: id(item, 'assignment:' + key), kind: 'assignment', path, hunkId, key, ours: read(ours, key), theirs: read(theirs, key) });
  }
  if (revised && /\.(?:txt|md)$/i.test(path)) {
    const excerpt = (side: SideCoverage): TextDifferenceFact['ours'] | undefined => {
      const { start, end } = side.span;
      const text = item.text.slice(start, end);
      if (side.status !== 'complete' || Array.from(text).length > 160 || text.split('\n').length > 3
          || /\[(?:REDACTED|email\]|home\])|[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]|\[truncated\]/i.test(text)) return;
      return { presence: 'observed', excerpt: text, span: side.span };
    };
    const left = excerpt(ours.coverage);
    const right = excerpt(theirs.coverage);
    if (left && right && left.excerpt !== right.excerpt) {
      result.push({ ...origin, id: id(item, 'text-difference'), kind: 'text-difference', path, hunkId, ours: left, theirs: right });
    }
  }
  return result;
}

/** Only accepts a trusted caller's redacted capture and authorized evidence IDs. */
export function extractStructuredFacts(input: {
  incidentId: string;
  items: readonly EvidenceItem[];
  authorizedEvidenceIds: readonly string[];
}, revised = false) {
  const { incidentId, items, authorizedEvidenceIds } = input;
  const ids = new Set(items.map((item) => item.id));
  if (!incidentId.trim() || ids.size !== items.length || authorizedEvidenceIds.some((id) => !ids.has(id))) {
    throw new Error('Invalid incident or authorized evidence set');
  }
  const allowed = new Set(authorizedEvidenceIds);
  const evidence = items.filter((item) => allowed.has(item.id)).map((item) => ({ ...item }));
  if (detectSecrets(evidence.map((item) => [item.label, item.text, item.source].join('\n')).join('\n')).length) {
    throw new Error('Evidence contains unredacted secrets');
  }
  const incidentDigest = hashValue({ incidentId, items });
  const id = (item: EvidenceItem, key: string) => 'F' + hashValue([incidentDigest, item.id, key]).slice(0, 24);
  const facts = evidence.filter((item) => item.kind === 'conflict').flatMap((item) => conflictFacts(item, id, revised));
  if (revised) {
    for (const item of evidence.filter((entry) => entry.kind === 'worktree' && !entry.untrusted && entry.source === 'snapshot.rawStatus vs signals.worktree')) {
      const match = /^raw_status_unmerged=(\d+); captured_conflicted_paths=(\d+); omitted_paths=(\d+); omitted_conflict_blocks=(\d+);/.exec(item.text);
      if (!match) continue;
      const [total, captured, omittedPaths, omittedBlocks] = match.slice(1).map(Number);
      if (total !== captured + omittedPaths || !(omittedPaths || omittedBlocks)) continue;
      facts.push({ id: id(item, 'capture-gap'), kind: 'capture-gap', evidenceId: item.id, captured, total, omittedPaths, omittedBlocks,
        omittedContent: 'unknown', span: span(item) });
    }
  }
  const sheet = extractFacts(evidence);
  for (const [side, name, sourceId, provenance] of [
    ['ours', sheet.branch, sheet.branchEvidenceId, 'current-branch-signal'],
    ['theirs', sheet.mergeMessageBranch, sheet.mergeMessageEvidenceId, 'prepared-merge-message'],
  ] as const) {
    const item = evidence.find((entry) => entry.id === sourceId);
    const source = side === 'ours' ? 'signals.branch' : 'snapshot.mergeMessage';
    if (item?.source === source && name && name !== '(detached)' && !name.includes('[REDACTED')) {
      facts.push({ id: id(item, 'branch'), kind: 'branch', evidenceId: item.id, side, name, provenance, span: span(item) });
    }
  }
  return { factSchemaVersion: 1 as const, incidentDigest, facts, evidence };
}
