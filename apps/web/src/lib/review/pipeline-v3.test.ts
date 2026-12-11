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
import { getScenario } from './scenarios';
import { archiveValidationContext, replayBenchmarkCall } from './benchmark-replay';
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

  it('rejects all-flags claims, requires the branch citation, and distinguishes runbook advice from incident facts', () => {
    const flags = getScenario('S10')!.repo;
    const ours = clipEvidenceSide(flags.ours['flags.env']!);
    const theirs = clipEvidenceSide(flags.theirs['flags.env']!);
    const item = conflict('E6', 'flags.env', ours.text, `${theirs.text}\n${truncationMetadataLine(ours, theirs)}`);
    const message: EvidenceItem = {
      id: 'E3', label: 'Prepared merge message', kind: 'operation', untrusted: true,
      text: `Merge branch '${flags.releaseBranch}'`, source: 'snapshot.mergeMessage',
    };
    const ctx = context([item, message], ['E3', 'E6', 'K6']);
    const branchText = 'Choosing theirs adopts the configuration from release/feature-flags.';
    const riskText = 'Because these are configuration flags, picking the wrong side could change runtime behavior and pose deployment risk.';
    const risk = { ...claim('C3', riskText, ['K6'], true), type: 'risk' };
    const result = validatePipelineV3(envelope([
      claim('C1', 'All flags have opposing values.', ['E6'], true),
      { ...claim('C2', branchText, ['E6']), type: 'option', basis: 'inference' },
      risk,
    ]), ctx);
    expect(result.report.claimChecks.map((check) => check.reasons)).toEqual([
      [expect.stringContaining('truncated')],
      ['not found in cited items: release/feature-flags'],
      ['repository claim cites no repository evidence (E#)', 'fact claim cites no repository evidence (E#)'],
    ]);
    expect(validatePipelineV3(envelope([
      { ...claim('C1', branchText, ['E6', 'E3']), type: 'option', basis: 'inference' },
      { ...risk, basis: 'inference', citations: ['K6', 'E6'] },
      { ...risk, id: 'C4', text: 'Configuration conflicts can affect deployments.', basis: 'inference', key: false },
    ]), ctx).report.status).toBe('accepted');
  });

  it('resolves the S03 TypeScript constants only against the cited hunk and correct sides in v3', () => {
    const spec = getScenario('S03')!.repo;
    const path = 'src/limits.ts';
    const item = conflict('E7', path, spec.ours[path]!, spec.theirs[path]!);
    const text = 'In src/limits.ts, the current branch defines MAX_AMOUNT=5000 while the incoming branch defines MAX_AMOUNT=2500.';
    const raw = envelope([claim('C4', text, ['E7'], true)]);
    const ctx = context([item], ['E7']);
    const result = validatePipelineV3(raw, ctx);
    expect(result.report.status, result.report.rejectionReasons.join('; ')).toBe('accepted');
    expect(result.resolutions[0]?.spans).toEqual([`E7 ${item.source}`]);
    expect(extractFactsV3([item]).conflicts[0]?.changes).toMatchObject([{ key: 'MAX_AMOUNT', ours: '5000', theirs: '2500' }]);
    expect(validatePipelineV2(raw, ctx).report.status).toBe('rejected');
    expect(validatePipelineV3(raw, context([item], [])).report.status).toBe('rejected');
    for (const unsupported of [text.replace('5000', '9000'), text.replace('5000', '2500').replace(/2500\.$/, '5000.')]) {
      expect(validatePipelineV3(envelope([claim('C4', unsupported, ['E7'], true)]), ctx).report.status).toBe('rejected');
    }
    const clipped = conflict('E7', path, 'export const MAX_AMOUNT = 5000…[1 chars truncated]', spec.theirs[path]!);
    expect(validatePipelineV3(raw, context([clipped], ['E7'])).report.status).toBe('rejected');
  });

  it('rejects a v3-only unsupported key claim and preserves standalone uncertainty', () => {
    const ours = clipEvidenceSide(flagLines('on'));
    const theirs = clipEvidenceSide(flagLines('off'));
    const item = conflict('E6', 'flags.env', ours.text, `${theirs.text}\n${truncationMetadataLine(ours, theirs)}`);
    const ctx = context([item], ['E6']);
    for (const text of ['All flags have opposing values.', 'The capture is shown in full.', 'No flags were omitted.', 'There are 44 flags.']) {
      const result = validatePipelineV3(envelope([claim('C1', text, ['E6'], true)]), ctx).report;
      expect(result.status).toBe('rejected');
      expect(result.rejectionReasons).toContain('1 key claim(s) not supported by cited evidence');
    }
    const operation: EvidenceItem = {
      id: 'E2', kind: 'operation', label: 'Merge', text: 'merge_in_progress=true',
      source: 'signals.operations', untrusted: false,
    };
    expect(validatePipelineV3(envelope([claim('C1', 'All flags have opposing values.', ['E2'], true)]),
      context([operation, item], ['E2', 'E6'])).report.status).toBe('rejected');
    const uncertainties = [
      'Which side (ours or theirs) should be kept for each FLAG is not determined by the evidence.',
      'The original pre‑merge values for each FLAG are unknown because they are not shown in the conflict hunk.',
      'The runtime impact of each flag on production is not documented.',
    ];
    const observed = [claim('C1', 'Ours sets FLAG_1=on_1 and theirs sets FLAG_1=off_1.', ['E6'], true)];
    expect(validatePipelineV3(envelope(observed, undefined, uncertainties), ctx).report.status).toBe('accepted');
    expect(validatePipelineV3(envelope(observed, undefined, [`${uncertainties[0]} There are 44 flags.`]), ctx).report.status).toBe('rejected');
  });

  it('binds a following side qualifier to its own assignment and rejects reversed suffixes', () => {
    const item = conflict('E7', 'src/limits.ts', 'export const MAX_AMOUNT = 5000;', 'export const MAX_AMOUNT = 2500;');
    const ctx = context([item], ['E7']);
    const positive = 'src/limits.ts defines MAX_AMOUNT = 5000 on the current side and MAX_AMOUNT = 2500 on the incoming side.';
    expect(validatePipelineV3(envelope([claim('C3', positive, ['E7'], true)]), ctx).report.status).toBe('accepted');
    for (const unsupported of [
      'src/limits.ts defines MAX_AMOUNT = 2500 on the current side and MAX_AMOUNT = 5000 on the incoming side.',
      'src/limits.ts sets MAX_AMOUNT=2500 on the current side.',
      'Ours sets MAX_AMOUNT=2500 on the incoming side.',
    ]) {
      const report = validatePipelineV3(envelope([claim('C3', unsupported, ['E7'], true)]), ctx).report;
      expect(report.status).toBe('rejected');
      expect(report.rejectionReasons).toContain('structured assignment or span mismatch');
    }
  });

  it('allows standalone selection questions but rejects universal and exact-total claims in decision fields', () => {
    const ours = clipEvidenceSide(flagLines('on'));
    const theirs = clipEvidenceSide(flagLines('off'));
    const item = conflict('E6', 'flags.env', ours.text, `${theirs.text}\n${truncationMetadataLine(ours, theirs)}`);
    const ctx = context([item], ['E6']);
    const claims = [claim('C1', 'Ours sets FLAG_1=on_1 and theirs sets FLAG_1=off_1.', ['E6'], true)];
    const uncertainty = 'Which side (ours or theirs) should be kept for each FLAG assignment is not determined by the evidence.';
    const question = 'Which side should be retained for each FLAG assignment?';
    const raw = (decision: string, gap: string) => JSON.stringify({
      ...JSON.parse(envelope(claims, undefined, [gap])), humanDecisionNeeded: decision,
    });
    expect(validatePipelineV3(raw(question, uncertainty), ctx).report.status).toBe('accepted');
    for (const assertion of ['Each FLAG assignment is present on both sides.', 'There are 44 flag assignments.']) {
      const report = validatePipelineV3(raw(question + ' ' + assertion, uncertainty + ' ' + assertion), ctx).report;
      expect(report.status).toBe('rejected');
      expect(report.rejectionReasons.some((reason) => reason.startsWith('human decision:') && reason.includes('unverifiable'))).toBe(true);
      expect(report.rejectionReasons.some((reason) => reason.startsWith('uncertainty 1:') && reason.includes('unverifiable'))).toBe(true);
    }
  });

  it('verifies abbreviated on/off ranges against every cited and correctly attributed pair', () => {
    const item = conflict('E6', 'flags.env', 'FLAG_1=on_1\nFLAG_2=on_2', 'FLAG_1=off_1\nFLAG_2=off_2');
    const text = 'In flags.env, ours sets FLAG_1=on_1 and theirs sets FLAG_1=off_1; the same on/off split appears through FLAG_2.';
    const raw = envelope([claim('C1', text, ['E6'], true)]);
    const run = (source: EvidenceItem) => validatePipelineV3(raw, context([source], ['E6'])).report;
    expect(run(item).status).toBe('accepted');
    expect(run({ ...item, text: item.text.replace('FLAG_2=off_2', 'FLAG_2=on_2') }).status).toBe('rejected');
    expect(run({ ...item, text: item.text.replace('FLAG_2=off_2', 'FLAG_9=off_9') }).status).toBe('rejected');
    expect(validatePipelineV3(raw, context([item], [])).report.status).toBe('rejected');
  });

  it('distinguishes verifiable fact-sheet diagnostics from unsupported KEY=VALUE prose', () => {
    const item = conflict('E6', 'config/payments.yaml', 'provider: mock', 'provider: stripe-sandbox');
    const ctx = context([item], ['E6']);
    const claims = [claim('C1', 'config/payments.yaml has provider changes.', ['E6'], true)];
    const diagnostic = 'The fact sheet parsed no KEY=VALUE differences for config/payments.yaml, although the raw hunk shows differing lines.';
    expect(validatePipelineV3(envelope(claims, undefined, [diagnostic]), ctx).report.status).toBe('accepted');
    expect(validatePipelineV3(envelope(claims, undefined, [diagnostic + ' The deployment sets KEY=VALUE.']), ctx).report.status).toBe('rejected');
    expect(validatePipelineV3(envelope(claims, undefined, [diagnostic]), context([item], [])).report.status).toBe('rejected');
  });

  it('rejects obvious decision placeholders without judging prose quality', () => {
    const item = conflict('E7', 'src/limits.ts', 'export const MAX_AMOUNT = 5000;', 'export const MAX_AMOUNT = 2500;');
    const ctx = context([item], ['E7']);
    const raw = envelope([claim('C1', 'Ours sets MAX_AMOUNT=5000.', ['E7'], true)]);
    expect(validatePipelineV3(raw, ctx).report.status).toBe('accepted');
    for (const humanDecisionNeeded of ['summary', 'true', ' Human Decision Needed. ']) {
      const result = validatePipelineV3(JSON.stringify({ ...JSON.parse(raw), humanDecisionNeeded }), ctx).report;
      expect(result).toMatchObject({ status: 'rejected', schemaValid: true, rejectionReasons: ['human decision is an empty value or placeholder'] });
    }
  });

  it('replays exact archived v3 context and rejects missing or modified archives', () => {
    const item = conflict('E7', 'src/limits.ts', 'export const MAX_AMOUNT = 5000;', 'export const MAX_AMOUNT = 2500;');
    const ctx = context([item], ['E7']);
    const rawOutput = envelope([claim('C1', 'Ours has MAX_AMOUNT=5000 and theirs has MAX_AMOUNT=2500.', ['E7'], true)]);
    const call = { rawOutput, pipelineVersion: 3 as const, evidenceIds: ['E7'] };
    const replay = archiveValidationContext(ctx, rawOutput);
    expect(replayBenchmarkCall({ ...call, replay }).report?.status).toBe('accepted');
    expect(replayBenchmarkCall(call).reason).toMatch(/not archived/);
    expect(replayBenchmarkCall({ ...call, rawOutput: rawOutput + ' ', replay }).reason).toMatch(/integrity/);
    expect(replayBenchmarkCall({ ...call, evidenceIds: ['E8'], replay }).reason).toMatch(/citation identities/);
    expect(replayBenchmarkCall({ ...call, replay: { ...replay, context: context([{ ...item, text: item.text.replace('5000', '6000') }], ['E7']) } }).reason).toMatch(/integrity/);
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
