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
});
