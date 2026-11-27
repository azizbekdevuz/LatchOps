import { describe, expect, it } from 'vitest';
import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { buildEvidence } from './evidence';
import { groundedResponse } from './fixture-responses';
import { KNOWLEDGE_BASE } from './knowledge';
import { buildPrompt } from './prompt';
import { classifyKeyClaimReasons, parseV2Checkpoint, summarizeV2Calls, validatePipelineV2 } from './resolve-spans';
import type { EvidenceItem } from './types';
import { validateExplanation, type ValidationContext } from './validate';

const snapshot = builtInBrokenSnapshot();
const signals = computeRepoSignals(snapshot);
const plan = generateRecoveryPlan({ snapshot, signals });
const realItems = buildEvidence({ snapshot, signals, plan }).evidence.items;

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

function envelope(claims: unknown[]) {
  return JSON.stringify({
    summary: 'Merge stopped on a conflict.',
    claims,
    uncertainties: ['Which side is intended is not in the evidence.'],
    recommendedAlternativeId: 'complete_merge',
    humanDecisionNeeded: 'Pick complete or abort.',
    schemaVersion: 1,
  });
}

const deploy = conflict('E6', 'deploy.env', 'PORT=8443\nREPLICAS=3\n', 'PORT=8080\nREPLICAS=2\n');
const health = conflict('E7', 'health.env', 'HEALTHCHECK_PATH=/healthz\n', 'HEALTHCHECK_PATH=/ready\n');
const otherPort = conflict('E8', 'other.env', 'PORT=7171\n', 'PORT=7172\n');

describe('pipeline v2 span resolution', () => {
  it('writes the canonical span for a valid v2 claim that does not author spans', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy], ['E6']));
    expect(result.report.schemaValid).toBe(true);
    expect(result.report.status).toBe('accepted');
    expect(result.resolutions[0]?.spans).toEqual(['E6 snapshot.unmergedFiles[deploy.env].conflictBlocks[0]']);
    expect(result.resolvedRaw).toContain('snapshot.unmergedFiles[deploy.env].conflictBlocks[0]');
    expect(raw).not.toContain('spans');
  });

  it('rejects model-authored spans, extra fields, and invalid enums before adaptation', () => {
    const spanned = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
      spans: ['E6'],
    }]);
    const spannedResult = validatePipelineV2(spanned, context([deploy], ['E6']));
    expect(spannedResult.report.schemaValid).toBe(false);
    expect(spannedResult.resolvedRaw).toBeNull();
    expect(spannedResult.output).toBeNull();
    expect(spannedResult.report.schemaErrors.join(' ')).toMatch(/spans: additional property/);
    expect(spanned).toContain('"spans":["E6"]');

    const extra = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'not-a-type',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
      note: 'extra',
    }]);
    const extraResult = validatePipelineV2(extra, context([deploy], ['E6']));
    expect(extraResult.report.schemaValid).toBe(false);
    expect(extraResult.resolvedRaw).toBeNull();
    expect(extraResult.report.schemaErrors.join(' ')).toMatch(/type: enum/);
    expect(extraResult.report.schemaErrors.join(' ')).toMatch(/note: additional property/);
  });

  it('rejects an unknown E# and K16 without inventing a source', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'state',
      key: true,
      citations: ['E99', 'K16'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy], ['E6', 'K1']));
    expect(result.report.status).toBe('rejected');
    expect(result.report.claimChecks[0]?.reasons.join(' ')).toMatch(/E99/);
    expect(result.report.claimChecks[0]?.reasons.join(' ')).toMatch(/K16/);
    expect(result.resolutions[0]?.spans).toEqual([]);
    expect(result.resolvedRaw).not.toContain('E99 snapshot');
  });

  it('rejects a repository fact that cites only runbook knowledge', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'state',
      key: true,
      citations: ['K5'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy], ['E6', 'K5']));
    expect(result.report.status).toBe('rejected');
    expect(result.report.claimChecks[0]?.reasons.join(' ')).toMatch(/no repository evidence/);
    expect(result.resolutions[0]?.spans).toEqual([]);
  });

  it('rejects the wrong conflict side after the span is resolved', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8080.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy], ['E6']));
    expect(result.resolutions[0]?.spans).toEqual(['E6 snapshot.unmergedFiles[deploy.env].conflictBlocks[0]']);
    expect(result.report.status).toBe('rejected');
    expect(result.report.claimChecks[0]?.reasons.join(' ')).toMatch(/side reversal/);
    expect(classifyKeyClaimReasons(result.report.claimChecks[0]?.reasons ?? [])).toBe('substantive-grounding');
  });

  it('rejects an assignment value that the cited evidence does not contain', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=9999.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy], ['E6']));
    expect(result.report.status).toBe('rejected');
    expect(result.report.claimChecks[0]?.reasons.join(' ')).toMatch(/9999|not on a cited conflict side|not found/);
  });

  it('maps several keys in one evidence item to that item once', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443 and REPLICAS=3.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy], ['E6']));
    expect(result.report.status).toBe('accepted');
    expect(result.resolutions[0]?.spans).toEqual(['E6 snapshot.unmergedFiles[deploy.env].conflictBlocks[0]']);
  });

  it('maps keys that live in different cited evidence items', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443 and HEALTHCHECK_PATH=/healthz.',
      type: 'state',
      key: true,
      citations: ['E6', 'E7'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy, health], ['E6', 'E7']));
    expect(result.report.status).toBe('accepted');
    expect(result.resolutions[0]?.spans).toEqual([
      'E6 snapshot.unmergedFiles[deploy.env].conflictBlocks[0]',
      'E7 snapshot.unmergedFiles[health.env].conflictBlocks[0]',
    ]);
  });

  it('fails closed when the same key is present in two cited conflict items', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'state',
      key: true,
      citations: ['E6', 'E8'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy, otherPort], ['E6', 'E8']));
    expect(result.report.status).toBe('rejected');
    expect(result.resolutions[0]?.spans).toEqual([]);
    expect(result.resolutions[0]?.unresolved.join(' ')).toMatch(/ambiguous evidence source for PORT/);
    expect(result.report.rejectionReasons.join(' ')).toMatch(/citation source unresolved/);
    expect(classifyKeyClaimReasons(result.resolutions[0]?.unresolved ?? [])).toBe('missing-evidence');
  });

  it('fails closed when the cited evidence does not contain the key', () => {
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets MISSING_KEY=1.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([deploy], ['E6']));
    expect(result.report.status).toBe('rejected');
    expect(result.resolutions[0]?.unresolved.join(' ')).toMatch(/no authorized evidence source for MISSING_KEY/);
  });

  it('does not attach a span to a claim that states no assignment', () => {
    const operation = realItems.find((item) => item.kind === 'operation')!;
    const raw = envelope([{
      id: 'C1',
      text: 'A merge is in progress and MERGE_HEAD is present.',
      type: 'state',
      key: true,
      citations: [operation.id],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context(realItems, [operation.id]));
    expect(result.resolutions[0]?.spans).toEqual([]);
    expect(result.resolutions[0]?.unresolved).toEqual([]);
    expect(result.report.status).toBe('accepted');
  });

  it('does not copy a secret value into the resolved span', () => {
    const secret = conflict('E6', 'deploy.env', 'AWS_ACCESS_KEY_ID=AKIAZ7QW3EXAMPLE4XYZ\nPORT=8443\n', 'PORT=8080\n');
    const raw = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
    }]);
    const result = validatePipelineV2(raw, context([secret], ['E6']));
    expect(result.resolutions[0]?.spans.join(' ')).not.toMatch(/AKIA/);
    expect(result.resolvedRaw).not.toMatch(/AKIAZ7QW3EXAMPLE4XYZ/);
  });

  it('keeps v1 validation unchanged and does not repair missing or malformed output', () => {
    const v1 = validateExplanation(groundedResponse(realItems, signals.worktree.conflictedPaths), context(realItems, realItems.map((item) => item.id).concat(KNOWLEDGE_BASE.map((chunk) => chunk.id))));
    expect(v1.report.status).toBe('accepted');
    const idOnly = envelope([{
      id: 'C1',
      text: 'Ours sets PORT=8443.',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
      spans: ['E6'],
    }]);
    expect(validateExplanation(idOnly, context([deploy], ['E6'])).report.claimChecks[0]?.reasons.join(' ')).toMatch(/span is not exactly/);
    const missing = validatePipelineV2(JSON.stringify({ summary: 'no claims' }), context([deploy], ['E6']));
    expect(missing.report.schemaValid).toBe(false);
    expect(missing.output).toBeNull();
    expect(missing.resolvedRaw).toBeNull();
    const malformed = validatePipelineV2('{', context([deploy], ['E6']));
    expect(malformed.report.schemaValid).toBe(false);
    expect(malformed.output).toBeNull();
    expect(malformed.resolutions).toEqual([]);
  });

  it('counts each unsupported key claim once and does not treat missing evidence as formatting', () => {
    const summary = summarizeV2Calls([
      { error: 'Groq HTTP 400 code=json_validate_failed missing_properties=claims', schemaValid: false, validationStatus: 'error', unsupportedKeyClaims: 0, keyClaims: 0, claimChecks: [], validatedOutput: null },
      { error: 'Groq HTTP 429 code=rate_limit_exceeded', schemaValid: false, validationStatus: 'error', unsupportedKeyClaims: 0, keyClaims: 0, claimChecks: [], validatedOutput: null },
      {
        error: null,
        schemaValid: true,
        validationStatus: 'rejected',
        unsupportedKeyClaims: 3,
        keyClaims: 3,
        validatedOutput: { claims: [{ id: 'C1', key: true }, { id: 'C2', key: true }, { id: 'C3', key: true }] },
        claimChecks: [
          { id: 'C1', support: 'unsupported', reasons: ['span is not exactly the cited evidence source: E6'] },
          { id: 'C2', support: 'unsupported', reasons: ['no authorized evidence source for PORT'] },
          { id: 'C3', support: 'unsupported', reasons: ['side reversal: claim says ours PORT=8080; evidence has deploy.env ours PORT=8443', 'ambiguous evidence source for PORT'] },
        ],
      },
      { error: null, schemaValid: true, validationStatus: 'accepted', unsupportedKeyClaims: 0, keyClaims: 1, claimChecks: [{ id: 'C1', support: 'supported', reasons: [] }], validatedOutput: { claims: [{ id: 'C1', key: true }] } },
    ]);
    expect(summary.attempted).toBe(summary.accepted + summary.schemaFailures + summary.providerFailures + summary.validationRejections);
    expect(summary.schemaFailures).toBe(1);
    expect(summary.providerFailures).toBe(1);
    expect(summary.accepted).toBe(1);
    expect(summary.validationRejections).toBe(1);
    expect(summary.formatKeyClaims).toBe(1);
    expect(summary.missingEvidenceKeyClaims).toBe(1);
    expect(summary.substantiveKeyClaims).toBe(1);
    expect(summary.formatKeyClaims + summary.missingEvidenceKeyClaims + summary.substantiveKeyClaims).toBe(summary.unsupportedKeyClaims);
  });

  it('initializes a missing v2 checkpoint and refuses a corrupt one', () => {
    expect(parseV2Checkpoint(null)).toBeNull();
    expect(parseV2Checkpoint(JSON.stringify({ pipelineVersion: 2, scenarios: [{ id: 'S01', calls: [], attempts: [] }] }))?.scenarios).toHaveLength(1);
    expect(() => parseV2Checkpoint('{')).toThrow(/unreadable/);
    expect(() => parseV2Checkpoint(JSON.stringify({ scenarios: [] }))).toThrow(/structurally invalid/);
    expect(() => parseV2Checkpoint(JSON.stringify({ pipelineVersion: 2, scenarios: [{ id: 'S01' }] }))).toThrow(/structurally invalid/);
  });
});
