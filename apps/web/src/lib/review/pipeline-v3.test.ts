import { describe, expect, it } from 'vitest';
import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { SnapshotV1Schema } from '@latchops/schema';
import { builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { buildEvidence, clipEvidenceSide, CONFLICT_SIDE_CHAR_LIMIT, truncationMetadataLine } from './evidence';
import { extractFacts, extractFactsV3, renderFactSheet } from './facts';
import { KNOWLEDGE_BASE } from './knowledge';
import { buildPrompt, SYSTEM_PROMPT_V2 } from './prompt';
import { validatePipelineV3 } from './pipeline-v3';
import { validatePipelineV2 } from './resolve-spans';
import type { EvidenceItem } from './types';
import type { ValidationContext } from './validate';

const snapshot = builtInBrokenSnapshot();
const signals = computeRepoSignals(snapshot);
const plan = generateRecoveryPlan({ snapshot, signals });

function conflict(id: string, path: string, ours: string, theirs: string): EvidenceItem {
  return {
    id,
    kind: 'conflict',
    label: `Conflict in ${path}`,
    text: `path=${path}; block=1; lines=1-4\nours (HEAD, current branch):\n${ours}\ntheirs (MERGE_HEAD, incoming branch):\n${theirs}`,
    source: `snapshot.unmergedFiles[${path}].conflictBlocks[0]`,
    untrusted: true,
  };
}

function context(items: EvidenceItem[], contextIds: string[]): ValidationContext {
  return { prompt: { contextIds }, items, knowledge: KNOWLEDGE_BASE, plan, signals };
}

function envelope(claims: unknown[], summary = 'Merge stopped on a conflict.', uncertainties = ['Which side is intended is not in the evidence.']) {
  return JSON.stringify({
    summary,
    claims,
    uncertainties,
    recommendedAlternativeId: null,
    humanDecisionNeeded: 'A person must choose which side to keep.',
    schemaVersion: 1,
  });
}

function claim(id: string, text: string, citations: string[], key = false) {
  return { id, text, type: 'state', key, citations, confidence: 'high', basis: 'fact' };
}

function flagLines(prefix: 'on' | 'off'): string {
  return Array.from({ length: 60 }, (_, index) => `FLAG_${index + 1}=${prefix}_${index + 1}`).join('\n');
}

describe('pipeline v3 factual safety', () => {
  it('keeps a 600-character side cap and does not treat truncated flags as absent', () => {
    expect(CONFLICT_SIDE_CHAR_LIMIT).toBe(600);
    const captured = SnapshotV1Schema.parse(builtInBrokenSnapshot());
    captured.unmergedFiles[0].path = 'flags.env';
    captured.unmergedFiles[0].conflictBlocks[0].oursContent = flagLines('on');
    captured.unmergedFiles[0].conflictBlocks[0].theirsContent = flagLines('off');
    const built = buildEvidence({ snapshot: captured, signals: computeRepoSignals(captured), plan: generateRecoveryPlan({ snapshot: captured, signals: computeRepoSignals(captured) }) });
    const flags = built.evidence.items.find((item) => item.kind === 'conflict');
    expect(flags?.text).toContain('truncation_metadata');
    expect(flags?.text).toContain('chars truncated');
    expect(clipEvidenceSide(flagLines('on')).omittedChars).toBeGreaterThan(0);

    const v1 = renderFactSheet(extractFacts(built.evidence.items), { includeSpan: false });
    const v3 = renderFactSheet(extractFactsV3(built.evidence.items), { includeSpan: false });
    expect(v1).toContain('theirs=absent');
    expect(v3).toContain('theirs_presence=unknown');
    expect(v3).not.toContain('theirs=absent');
    expect(v3).toContain('a key missing on a truncated side is unknown, not absent');
    const unknown = extractFactsV3(built.evidence.items).conflicts[0]?.changes.filter((change) => change.theirsPresence === 'unknown') ?? [];
    expect(unknown.map((change) => change.key)).toEqual(expect.arrayContaining(['FLAG_42', 'FLAG_43', 'FLAG_44']));
  });

  it('rejects S10 totals, every-flag wording, and absence claims when a side is truncated', () => {
    const ours = clipEvidenceSide(flagLines('on'));
    const theirs = clipEvidenceSide(flagLines('off'));
    const item = conflict(
      'E6',
      'flags.env',
      ours.text,
      `${theirs.text}\n${truncationMetadataLine(ours, theirs)}`,
    );
    const ctx = context([item], ['E6']);
    const rejected = validatePipelineV3(envelope([
      claim('C2', 'The conflicted file is flags.env with 44 flag assignments.', ['E6'], true),
      claim('C3', 'For each flag, ours assigns on_X while theirs assigns off_X.', ['E6'], true),
      claim('C4', 'FLAG_42-44 are present only in ours and absent in theirs.', ['E6']),
    ], 'flags.env has 44 flag assignments and FLAG_42 was added only in ours.'), ctx);
    expect(rejected.report.status).toBe('rejected');
    expect(rejected.report.rejectionReasons.join(' ')).toMatch(/unverifiable/);
    expect(rejected.report.unsupportedKeyClaims).toBeGreaterThan(0);

    const observed = validatePipelineV3(envelope([
      claim('C1', 'Ours sets FLAG_1=on_1 and theirs sets FLAG_1=off_1.', ['E6'], true),
      claim('C2', 'The pre-merge base values are unknown.', ['E6']),
    ]), ctx);
    expect(observed.report.status, observed.report.rejectionReasons.join('; ')).toBe('accepted');
  });

  it('rejects an exclusive drop of shared Korean prose and accepts the quoted sentences', () => {
    const item = conflict(
      'E6',
      'messages/checkout.txt',
      '결제가 정상적으로 완료되었습니다.',
      '주문이 접수되었습니다. 결제가 완료되었습니다.',
    );
    const ctx = context([item], ['E6']);
    const misleading = validatePipelineV3(envelope([
      claim('C6', 'Choosing the incoming side keeps the order message and drops the payment message.', ['E6']),
      claim('C1', 'The conflicted file is messages/checkout.txt.', ['E6'], true),
    ]), ctx);
    expect(misleading.report.status).toBe('rejected');
    expect(misleading.report.rejectionReasons.join(' ')).toMatch(/non-key claim/);
    expect(misleading.report.claimChecks.find((check) => check.claimId === 'C6')?.reasons.join(' ')).toMatch(/shared prose/);

    const quoted = validatePipelineV3(envelope([
      claim('C3', 'The current branch version says 결제가 정상적으로 완료되었습니다.', ['E6'], true),
      claim('C4', 'The incoming branch version says 주문이 접수되었습니다. 결제가 완료되었습니다.', ['E6'], true),
    ]), ctx);
    expect(quoted.report.status, quoted.report.rejectionReasons.join('; ')).toBe('accepted');
  });

  it('rejects S03 branch names on non-key claims that v2 still accepts', () => {
    const items = [
      conflict('E6', 'config/payments.yaml', 'provider: mock\nretries: 3\ntimeout_ms: 2000', 'provider: stripe-sandbox\nretries: 1\ntimeout_ms: 4000'),
      conflict('E7', 'src/limits.ts', 'export const MAX_AMOUNT = 5000;', 'export const MAX_AMOUNT = 2500;'),
      {
        id: 'E3',
        kind: 'operation' as const,
        label: 'Prepared merge message',
        text: "Merge branch 'release/payments-v2'",
        source: 'snapshot.mergeMessage',
        untrusted: true,
      },
    ];
    const raw = envelope([
      claim('C1', 'Two files are conflicted: config/payments.yaml and src/limits.ts.', ['E6', 'E7'], true),
      claim('C4', 'The incoming branch (release/payments-v2) sets provider to stripe-sandbox, retries to 1, timeout_ms to 4000, and MAX_AMOUNT to 2500.', ['E6', 'E7']),
    ]);
    const ctx = context(items, ['E3', 'E6', 'E7']);
    const v2 = validatePipelineV2(raw, ctx);
    expect(v2.report.status).toBe('accepted');
    expect(v2.report.unsupportedKeyClaims).toBe(0);
    expect(v2.report.claimChecks.find((check) => check.claimId === 'C4')?.support).toBe('unsupported');
    const v3 = validatePipelineV3(raw, ctx);
    expect(v3.report.status).toBe('rejected');
    expect(v3.report.unsupportedKeyClaims).toBe(0);
    expect(v3.report.rejectionReasons.join(' ')).toMatch(/non-key claim/);
  });

  it('rejects a modify/delete direction the evidence does not state', () => {
    const items = [
      {
        id: 'E6',
        kind: 'conflict' as const,
        label: 'Conflict in legacy-routes.json',
        text: 'path=legacy-routes.json; no conflict-marker blocks found (likely a modify/delete or binary conflict)',
        source: 'snapshot.unmergedFiles[legacy-routes.json]',
        untrusted: true,
      },
      {
        id: 'E3',
        kind: 'operation' as const,
        label: 'Prepared merge message',
        text: "Merge branch 'release/remove-legacy'",
        source: 'snapshot.mergeMessage',
        untrusted: true,
      },
    ];
    const ctx = context(items, ['E3', 'E6', 'K5']);
    const directed = validatePipelineV3(envelope([
      claim('C3', 'The conflict is a modify/delete conflict: main modified the file while release/remove-legacy deleted it.', ['K5', 'E6'], true),
      claim('C2', 'The conflicted file is legacy-routes.json.', ['E6'], true),
    ]), ctx);
    expect(directed.report.status).toBe('rejected');
    expect(directed.report.claimChecks.find((check) => check.claimId === 'C3')?.reasons.join(' ')).toMatch(/not stated by the cited evidence|release\/remove-legacy/);

    const cautious = validatePipelineV3(envelope([
      claim('C3', 'The conflict is likely a modify/delete conflict with no conflict markers.', ['E6', 'K5'], true),
      claim('C2', 'The conflicted file is legacy-routes.json.', ['E6'], true),
    ]), ctx);
    expect(cautious.report.status, cautious.report.rejectionReasons.join('; ')).toBe('accepted');
  });

  it('rejects a summary total and an uncertainty that contradicts the operation flags', () => {
    const ours = clipEvidenceSide(flagLines('on'));
    const theirs = clipEvidenceSide(flagLines('off'));
    const item = conflict('E6', 'flags.env', ours.text, `${theirs.text}\n${truncationMetadataLine(ours, theirs)}`);
    const operation: EvidenceItem = {
      id: 'E2',
      kind: 'operation',
      label: 'In-progress operation',
      text: 'merge_in_progress=true; MERGE_HEAD=abc; rebase_in_progress=false; cherry_pick_in_progress=false; revert_in_progress=false',
      source: 'signals.operations',
      untrusted: false,
    };
    const result = validatePipelineV3(envelope(
      [claim('C1', 'The merge is in progress.', ['E2'], true)],
      'The file has 44 flag assignments.',
      ['The evidence does not indicate whether this was a rebase or a cherry-pick.'],
    ), context([item, operation], ['E2', 'E6']));
    expect(result.report.status).toBe('rejected');
    expect(result.report.rejectionReasons.join(' ')).toMatch(/summary:/);
    expect(result.report.rejectionReasons.join(' ')).toMatch(/uncertainty 1:/);
  });

  it('puts truncation presence in the v3 prompt and leaves the v2 prompt unchanged', () => {
    const ours = clipEvidenceSide(flagLines('on'));
    const theirs = clipEvidenceSide(flagLines('off'));
    const item = conflict('E6', 'flags.env', ours.text, `${theirs.text}\n${truncationMetadataLine(ours, theirs)}`);
    const v3 = buildPrompt([item], 'direct', { pipeline: 3 });
    const v2 = buildPrompt([item], 'direct', { pipeline: 2 });
    expect(v3.system).toContain('A key missing from a truncated side is unknown');
    expect(v3.user).toContain('theirs_presence=unknown');
    expect(v2.system).toBe(SYSTEM_PROMPT_V2);
    expect(v2.system).not.toContain('truncated side is unknown');
    expect(v2.user).toContain('theirs=absent');
    expect(v2.user).not.toContain('theirs_presence=unknown');
  });
});
