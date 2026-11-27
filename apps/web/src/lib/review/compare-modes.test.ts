import { describe, expect, it } from 'vitest';
import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { compareExplanationModes } from './compare-modes';
import { draftExplanation } from './draft';
import { buildEvidence } from './evidence';
import { KNOWLEDGE_BASE } from './knowledge';
import { fixtureProvider } from './llm';

const snapshot = builtInBrokenSnapshot();
const signals = computeRepoSignals(snapshot);
const plan = generateRecoveryPlan({ snapshot, signals });
const items = buildEvidence({ snapshot, signals, plan }).evidence.items;

describe('compareExplanationModes', () => {
  it('runs both modes with the same settings and does not count a fixture as a model score', async () => {
    const provider = fixtureProvider((prompt) => draftExplanation(items, prompt.mode));
    const calls = await compareExplanationModes({ items, knowledge: KNOWLEDGE_BASE, plan, signals, provider });
    expect(calls.map((call) => call.mode)).toEqual(['direct', 'rag']);
    expect(calls.every((call) => call.countsAsModelEvaluation === false)).toBe(true);
    expect(calls.every((call) => call.validationStatus === 'accepted')).toBe(true);
    expect(calls.every((call) => call.rawOutput && call.validatedOutput && call.leakedFactIds.length === 0)).toBe(true);
    expect(calls[0].settings).toEqual(calls[1].settings);
    expect(calls[0].provider).toBe('fixture');
  });

  it('keeps a provider failure as a failure', async () => {
    const provider = fixtureProvider(() => {
      throw new Error('provider unavailable');
    });
    const calls = await compareExplanationModes({ items, knowledge: KNOWLEDGE_BASE, plan, signals, provider });
    expect(calls.every((call) => call.validationStatus === 'error' && call.countsAsModelEvaluation === false && call.rawOutput === null)).toBe(true);
    expect(calls[0].error).toContain('provider unavailable');
  });

  it('runs only the requested mode when a resume skips a completed one', async () => {
    const seen: string[] = [];
    const provider = fixtureProvider((prompt) => {
      seen.push(prompt.mode);
      return draftExplanation(items, prompt.mode);
    });
    const calls = await compareExplanationModes({ items, knowledge: KNOWLEDGE_BASE, plan, signals, provider, modes: ['rag'] });
    expect(seen).toEqual(['rag']);
    expect(calls.map((call) => call.mode)).toEqual(['rag']);
  });

  it('keeps the raw v2 response and stores the resolved spans separately', async () => {
    const conflictId = items.find((item) => item.kind === 'conflict')!.id;
    const provider = fixtureProvider(() => JSON.stringify({
      summary: 'Merge stopped on a conflict.',
      claims: [{
        id: 'C1',
        text: 'Ours sets PORT=8443.',
        type: 'state',
        key: true,
        citations: [conflictId],
        confidence: 'high',
        basis: 'fact',
      }],
      uncertainties: ['Which side is intended is not in the evidence.'],
      recommendedAlternativeId: 'complete_merge',
      humanDecisionNeeded: 'Pick complete or abort.',
      schemaVersion: 1,
    }));
    const calls = await compareExplanationModes({ items, knowledge: KNOWLEDGE_BASE, plan, signals, provider, modes: ['direct'], pipeline: 2 });
    expect(calls[0]?.pipelineVersion).toBe(2);
    expect(calls[0]?.rawOutput).not.toContain('"spans"');
    expect(calls[0]?.resolvedOutput).toContain('snapshot.unmergedFiles');
    expect(calls[0]?.schemaValid).toBe(true);
    expect(calls[0]?.validationStatus).toBe('accepted');
    expect(calls[0]?.countsAsModelEvaluation).toBe(false);
  });
});
