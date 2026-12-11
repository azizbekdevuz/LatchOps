import { conflictTruncation, extractFactsV3, parseAssignments } from './facts';
import { validatePipelineV2, type PipelineV2Result } from './resolve-spans';
import type { EvidenceItem, ExplanationOutput } from './types';
import { extractEntities, type ValidationContext } from './validate';

const EACH_RE = /\b(?:(?:every|each)\s+(?:flag|key|assignment)|all\s+(?:the\s+)?(?:flags|keys|assignments))\b/i;
const ONLY_SIDE_RE = /\bonly\s+(?:in|on)\s+(?:ours|theirs|the current|the incoming)\b/i;
const COMPLETE_CAPTURE_RE = /\b(?:shown in full|no (?:flags|keys|assignments|lines) (?:are |were )?omitted)\b/i;
// Recognize standalone selection questions. Other clauses and exact counts
// still go through the completeness checks, even in decision/uncertainty fields.
const SELECTION_SCOPE = '(?:each|every) (?:flag(?: assignment| key)?|assignment|key)';
const SIDE_SELECTION = 'which side(?: \\(ours or theirs\\))?';
const NON_ASSERTIVE_CHOICE = [
  new RegExp('^' + SIDE_SELECTION + ' should be (?:kept|retained|selected) for ' + SELECTION_SCOPE
    + '(?: is not (?:determined|specified) by the evidence)?[.?]?$', 'i'),
  new RegExp('^(?:(?:the|a) reviewer|a person|the developer) (?:must|needs to) decide ' + SIDE_SELECTION
    + ' to (?:keep|retain|select) for ' + SELECTION_SCOPE + '[.]?$', 'i'),
];
const NON_ASSERTIVE_UNCERTAINTY = [
  /^the original pre[-‑]merge values for each flag are unknown because they are not shown in the conflict hunk\.?$/i,
  /^the runtime impact of each flag on production is not documented\.?$/i,
];
const ACTOR = '(?:main|ours|theirs|current branch|incoming branch|release\\/[A-Za-z0-9._/-]+)';
const MODIFIED_ACTOR_RE = new RegExp(`\\b${ACTOR}\\b[^.]{0,80}\\b(?:modified|edited)\\b`, 'i');
const DELETED_ACTOR_RE = new RegExp(`\\b${ACTOR}\\b[^.]{0,80}\\bdeleted\\b|\\bdeleted\\b[^.]{0,80}\\b${ACTOR}\\b`, 'i');
const DROP_RE = /\b(?:drops?|dropping|discards?)\b/i;

function conflictsOf(items: EvidenceItem[]): EvidenceItem[] {
  return items.filter((item) => item.kind === 'conflict');
}

function isTruncated(items: EvidenceItem[]): boolean {
  return conflictsOf(items).some((item) => {
    const truncation = conflictTruncation(item.text);
    return truncation.ours || truncation.theirs;
  });
}

function observedDifferences(items: EvidenceItem[]): number {
  const sheet = extractFactsV3(items);
  return sheet.conflicts.reduce((sum, conflict) => sum + conflict.changes.filter((change) =>
    change.oursPresence === 'observed' && change.theirsPresence === 'observed').length, 0);
}

const COUNT_WORD: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

/** Narrow deterministic gaps. This is not a general reading of the sentence. */
export function completenessProblems(text: string, items: EvidenceItem[], field: 'assertion' | 'uncertainty' | 'decision' = 'assertion'): string[] {
  const reasons: string[] = [];
  const truncated = isTruncated(items);
  const nonAssertive = field !== 'assertion' && NON_ASSERTIVE_CHOICE.some((pattern) => pattern.test(text.trim()))
    || field === 'uncertainty' && NON_ASSERTIVE_UNCERTAINTY.some((pattern) => pattern.test(text.trim()));
  if (truncated && !nonAssertive && (EACH_RE.test(text) || ONLY_SIDE_RE.test(text) || COMPLETE_CAPTURE_RE.test(text) || /\babsent\b/i.test(text) || /\badded only\b/i.test(text))) {
    reasons.push('completeness claim is unverifiable because a cited conflict side is truncated');
  }
  const counts = [...text.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:flag\s+)?(?:conflicting\s+)?(keys?|assignments?|flags?)\b/gi)];
  if (counts.length === 0) return reasons;
  if (truncated) {
    reasons.push('exact key or flag total is unverifiable because a cited conflict side is truncated');
    return reasons;
  }
  const actual = observedDifferences(items);
  for (const match of counts) {
    const raw = match[1].toLowerCase();
    const stated = COUNT_WORD[raw] ?? Number(raw);
    if (stated !== actual) reasons.push(`states ${stated} keys or assignments; captured evidence shows ${actual}`);
  }
  return reasons;
}

function citedItems(ids: string[], ctx: ValidationContext): EvidenceItem[] {
  return ctx.items.filter((item) => ids.includes(item.id));
}

export function directionProblems(text: string, evidenceText: string): string[] {
  const modified = MODIFIED_ACTOR_RE.test(text);
  const deleted = DELETED_ACTOR_RE.test(text);
  if (!modified || !deleted) return [];
  if (/\bmodified\b/i.test(evidenceText) && /\bdeleted\b/i.test(evidenceText)) return [];
  return ['which side modified or deleted the file is not stated by the cited evidence'];
}

function sharedProse(left: string, right: string): boolean {
  const shortest = left.length <= right.length ? left : right;
  const other = shortest === left ? right : left;
  for (let size = Math.min(24, shortest.length); size >= 6; size -= 1) {
    for (let index = 0; index + size <= shortest.length; index += 1) {
      const span = shortest.slice(index, index + size);
      if (/^\s+$/.test(span)) continue;
      if (other.includes(span)) return true;
    }
  }
  return false;
}

function sideText(item: EvidenceItem): { ours: string; theirs: string } | null {
  const oursMark = 'ours (HEAD, current branch):';
  const theirsMark = 'theirs (MERGE_HEAD, incoming branch):';
  const oursAt = item.text.indexOf(oursMark);
  const theirsAt = item.text.indexOf(theirsMark);
  if (oursAt < 0 || theirsAt < 0) return null;
  return {
    ours: item.text.slice(oursAt + oursMark.length, theirsAt).trim(),
    theirs: item.text.slice(theirsAt + theirsMark.length).trim(),
  };
}

export function proseDropProblems(text: string, items: EvidenceItem[]): string[] {
  if (!DROP_RE.test(text)) return [];
  for (const item of conflictsOf(items)) {
    const sides = sideText(item);
    if (!sides || !sides.ours || !sides.theirs) continue;
    if (parseAssignments(sides.ours).size > 0 || parseAssignments(sides.theirs).size > 0) continue;
    if (!sharedProse(sides.ours, sides.theirs)) continue;
    const uniqueQuote = [...sides.ours.matchAll(/\S{6,}/g), ...sides.theirs.matchAll(/\S{6,}/g)]
      .some((match) => text.includes(match[0]) && (sides.ours.includes(match[0]) !== sides.theirs.includes(match[0])));
    if (!uniqueQuote) return ['exclusive drop of shared prose is unverifiable from the cited conflict'];
  }
  return [];
}

function operationContradiction(text: string, items: EvidenceItem[]): string[] {
  if (!/does not (?:indicate|show|say).{0,120}(?:rebase|cherry-pick)/i.test(text)) return [];
  const operation = items.find((item) => item.kind === 'operation' && item.text.includes('merge_in_progress='));
  if (!operation) return [];
  if (/merge_in_progress=true/.test(operation.text) && /rebase_in_progress=false/.test(operation.text) && /cherry_pick_in_progress=false/.test(operation.text)) {
    return ['uncertainty contradicts the captured merge, rebase, and cherry-pick flags'];
  }
  return [];
}

function unsupportedContextEntities(text: string, corpus: string): string[] {
  const missing = extractEntities(text).filter((entity) => !corpus.includes(entity.toLowerCase()));
  return missing.length > 0 ? [`not found in the provided context: ${missing.join(', ')}`] : [];
}

function corpus(items: EvidenceItem[], knowledgeText: string): string {
  const joined = `${items.map((item) => item.text).join('\n')}\n${knowledgeText}`;
  return `${joined}\n${joined.replace(/\s*=\s*/g, '=')}`.toLowerCase();
}

/**
 * Pipeline v3 keeps v2 span resolution and key-claim counts.
 * Acceptance also requires every claim, the summary, and the uncertainties to pass the closed checks below.
 */
export function validatePipelineV3(raw: string, ctx: ValidationContext): PipelineV2Result {
  const base = validatePipelineV2(raw, { ...ctx, pipeline: 3 });
  if (!base.output) return base;
  const output = base.output;
  const reasons = [...base.report.rejectionReasons];
  const decision = output.humanDecisionNeeded.trim().replace(/[.!?]+$/, '').trim();
  if (!decision || /^(?:true|false|null|undefined|n\/a|none|summary|human[\s_-]*decision[\s_-]*needed)$/i.test(decision)) {
    reasons.push('human decision is an empty value or placeholder');
  }
  const claimChecks = base.report.claimChecks.map((check) => ({ ...check, reasons: [...check.reasons] }));
  const knowledgeText = ctx.knowledge.map((chunk) => `${chunk.title}\n${chunk.text}`).join('\n');
  const fullCorpus = corpus(ctx.items, knowledgeText);

  const addClaim = (id: string, reason: string) => {
    const check = claimChecks.find((entry) => entry.claimId === id);
    if (!check) return;
    check.reasons.push(reason);
    check.support = 'unsupported';
  };

  for (const claim of output.claims) {
    const cited = citedItems(claim.citations, ctx);
    const scope = cited.length > 0 ? cited : ctx.items;
    const coverageScope = conflictsOf(cited).length > 0 ? cited : ctx.items;
    for (const reason of [
      ...completenessProblems(claim.text, coverageScope),
      ...directionProblems(claim.text, scope.map((item) => item.text).join('\n')),
      ...proseDropProblems(claim.text, scope),
    ]) addClaim(claim.id, reason);
  }

  const nonKeyUnsupported = claimChecks.filter((check) => !check.key && check.support === 'unsupported').length;
  if (nonKeyUnsupported > 0) reasons.push(`${nonKeyUnsupported} non-key claim(s) not supported by cited evidence`);

  const proseTargets: Array<{ label: string; text: string }> = [
    { label: 'summary', text: output.summary },
    { label: 'human decision', text: output.humanDecisionNeeded },
    ...output.uncertainties.map((text, index) => ({ label: `uncertainty ${index + 1}`, text })),
  ];
  for (const target of proseTargets) {
    // Allow the literal notation only in a standalone, verifiable diagnostic
    // about the deterministic fact sheet. Ordinary KEY=VALUE claims still fail.
    const diagnostic = target.label.startsWith('uncertainty ')
      ? /^The fact sheet parsed no KEY=VALUE differences for ([\w./-]+), although the raw hunk shows differing lines\.$/.exec(target.text)
      : null;
    const confirmsDiagnostic = diagnostic && extractFactsV3(ctx.items.filter((item) => ctx.prompt.contextIds.includes(item.id))).conflicts
      .some((fact) => fact.path === diagnostic[1] && fact.changes.length === 0 && ctx.items.some((item) => {
        if (item.id !== fact.evidenceId) return false;
        const sides = sideText(item);
        return sides && sides.ours !== sides.theirs;
      }));
    const found = [
      ...completenessProblems(target.text, ctx.items, target.label === 'human decision' ? 'decision'
        : target.label.startsWith('uncertainty ') ? 'uncertainty' : 'assertion'),
      ...directionProblems(target.text, ctx.items.map((item) => item.text).join('\n')),
      ...operationContradiction(target.text, ctx.items),
      ...unsupportedContextEntities(confirmsDiagnostic ? target.text.replace('KEY=VALUE', 'assignments') : target.text, fullCorpus),
    ];
    for (const reason of found) reasons.push(`${target.label}: ${reason}`);
  }

  const unsupportedKeyClaims = claimChecks.filter((check) => check.key && check.support === 'unsupported').length;
  if (unsupportedKeyClaims > 0) {
    const keyReason = `${unsupportedKeyClaims} key claim(s) not supported by cited evidence`;
    const index = reasons.findIndex((reason) => /^\d+ key claim\(s\) not supported by cited evidence$/.test(reason));
    if (index === -1) reasons.push(keyReason);
    else reasons[index] = keyReason;
  }
  const unsupportedClaims = claimChecks.filter((check) => check.support === 'unsupported').length;
  const status = reasons.length > 0 ? 'rejected' : base.report.status;
  return {
    ...base,
    output: output satisfies ExplanationOutput,
    report: {
      ...base.report,
      status,
      claimChecks,
      unsupportedKeyClaims,
      unsupportedClaims,
      rejectionReasons: reasons,
    },
  };
}
