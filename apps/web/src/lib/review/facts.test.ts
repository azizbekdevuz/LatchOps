import { describe, expect, it } from 'vitest';
import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { MERGE_CONFLICT_DEMO, builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { draftExplanation } from './draft';
import { buildEvidence } from './evidence';
import { extractFacts, parseAssignments, renderFactSheet } from './facts';
import { KNOWLEDGE_BASE } from './knowledge';
import { buildPrompt } from './prompt';
import { buildS01EvidenceRecord } from './s01-record';
import type { EvidenceItem } from './types';
import { validateExplanation } from './validate';

const snapshot = builtInBrokenSnapshot();
const signals = computeRepoSignals(snapshot);
const plan = generateRecoveryPlan({ snapshot, signals });
const items = buildEvidence({ snapshot, signals, plan }).evidence.items;

describe('extractFacts S01', () => {
  const sheet = extractFacts(items);

  it('copies ours and theirs from the conflict hunk and does not invent the base', () => {
    const conflict = sheet.conflicts[0];
    expect(conflict.path).toBe('deploy.env');
    expect(conflict.source).toContain('deploy.env');
    const byKey = Object.fromEntries(conflict.changes.map((change) => [change.key, change]));
    expect(byKey.PORT).toEqual({ key: 'PORT', ours: '8443', theirs: '8080' });
    expect(byKey.REPLICAS).toEqual({ key: 'REPLICAS', ours: '3', theirs: '2' });
    expect(byKey.ENVIRONMENT).toEqual({ key: 'ENVIRONMENT', ours: 'production', theirs: 'staging' });
    expect(byKey.HEALTHCHECK_PATH).toEqual({ key: 'HEALTHCHECK_PATH', ours: '/healthz', theirs: '/ready' });
    expect(byKey.ROLLOUT_STRATEGY).toBeUndefined();
    const rendered = renderFactSheet(sheet);
    expect(rendered).not.toContain('REPLICAS=1');
    expect(rendered).toContain('original assignment is unknown');
    expect(parseAssignments(MERGE_CONFLICT_DEMO.baseEnv).get('REPLICAS')).toBe('1');
  });

  it('names the branch from signals and the incoming branch only from the merge message', () => {
    expect(sheet.branch).toBe('main');
    expect(sheet.mergeInProgress).toBe(true);
    expect(sheet.mergeMessageBranch).toBe('release/checkout-api');
    expect(sheet.conflictedPaths).toEqual(['deploy.env']);
  });

  it('records contradictory captured values as unknown', () => {
    const base: Omit<EvidenceItem, 'id' | 'text'> = {
      kind: 'conflict',
      label: 'Conflict',
      source: 'snapshot.unmergedFiles[deploy.env].conflictBlocks[0]',
      untrusted: true,
    };
    const hunk = (port: string) =>
      `path=deploy.env; block=1; lines=1-2\nours (HEAD, current branch):\nPORT=${port}\ntheirs (MERGE_HEAD, incoming branch):\nPORT=8080`;
    const contradictory = extractFacts([
      { ...base, id: 'E1', text: hunk('8443'), source: 'snapshot.unmergedFiles[deploy.env].conflictBlocks[0]' },
      { ...base, id: 'E2', text: hunk('9999'), source: 'snapshot.unmergedFiles[deploy.env].conflictBlocks[1]' },
    ]);
    expect(contradictory.unknown.some((line) => line.includes('PORT has contradictory'))).toBe(true);
  });
});

describe('draftExplanation', () => {
  it('is accepted for the checkout conflict in direct and RAG context', () => {
    for (const mode of ['direct', 'rag'] as const) {
      const prompt = buildPrompt(items, mode);
      const { report } = validateExplanation(draftExplanation(items, mode), {
        prompt,
        items,
        knowledge: KNOWLEDGE_BASE,
        plan,
        signals,
      });
      expect(report.status, report.rejectionReasons.join('; ')).toBe('accepted');
      expect(report.unsupportedKeyClaims).toBe(0);
    }
  });
});

describe('S01 evidence record', () => {
  it('matches the fixture sides and does not call a model', () => {
    const record = buildS01EvidenceRecord({ status: 'blocked', countsAsModelEvaluation: false, reason: 'probe not run in this test' });
    expect(record.groundTruth.compared.every((row) => row.agrees)).toBe(true);
    expect(record.groundTruth.compared.every((row) => row.baseInEvidence === false)).toBe(true);
    expect(record.retrieval.pinnedIncludesConflict).toBe(true);
    expect(record.retrieval.knowledgeIds).toContain('K6');
    expect(record.deterministicDraft.status).toBe('accepted');
    expect(record.liveModel.status).toBe('blocked');
    expect(record.liveModel.countsAsModelEvaluation).toBe(false);
    expect(record.deterministicDraft.countsAsModelEvaluation).toBe(false);
    expect(record.retrieval.directFactsOutsideContext).toEqual([]);
    expect(record.retrieval.ragFactsOutsideContext).toEqual([]);
    expect(record.retrieval.crowding.unpinnedRetrievesRelevant).toBe(false);
  });
});
