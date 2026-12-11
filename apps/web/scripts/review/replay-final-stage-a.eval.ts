import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sha256 } from '@/lib/review/canonical';
import type { ExperimentCapture } from '@/lib/review/experiment';
import { detectSecrets } from '@/lib/review/redact';
import { evaluateRuntimeExplanation, prepareRuntimeExplanation } from '@/lib/review/runtime-explanation';
import { STRUCTURED_EVIDENCE_REVISION } from '@/lib/review/structured-pipeline';

it('replays both unchanged Stage A outputs through the updated renderer without inference', () => {
  const file = readFileSync('../../docs/submission/results/benchmarks/experiment-1ef273d5-e582-4c0b-a8dc-d87ffd087a28.json', 'utf8');
  expect(sha256(file)).toBe('2385c9916cf6688906bcd566917973560ae3e4055e1ed88f3895855110e5298a');
  const archive = JSON.parse(file) as {
    captured: Record<string, ExperimentCapture>;
    cases: Array<{ scenario: string; outcome: { rawOutput: string; rawOutputSha256: string; status: string; validation: { renderedExplanation: string } } }>;
  };
  expect(archive.cases.map(({ scenario }) => scenario)).toEqual(['S05', 'S07']);
  for (const { scenario, outcome } of archive.cases) {
    const capture = archive.captured[scenario];
    const { context } = prepareRuntimeExplanation(scenario + ':' + capture.evidenceHash, capture.evidence, 'direct', STRUCTURED_EVIDENCE_REVISION);
    expect(sha256(outcome.rawOutput)).toBe(outcome.rawOutputSha256);
    const replay = evaluateRuntimeExplanation(outcome.rawOutput, context);
    expect(replay.validation.status).toBe(outcome.status);
    expect(detectSecrets(replay.renderedExplanation)).toEqual([]);
    if (scenario === 'S05') {
      expect(outcome.validation.renderedExplanation).toContain('Can you inspect the cited conflict evidence');
      expect(replay.renderedExplanation).toMatch(/Developer decision\nCompare the masked settings locally.+Keep credential values private/);
    } else {
      expect(replay.renderedExplanation).toBe(outcome.validation.renderedExplanation);
    }
    const current = prepareRuntimeExplanation(scenario + ':' + capture.evidenceHash, capture.evidence, 'direct');
    const original = JSON.parse(outcome.rawOutput);
    const ids = [...new Set(original.humanDecisionNeeded.factIds.map((factId: string) =>
      context.facts.find((fact) => fact.id === factId)!.evidenceId))];
    const actions = original.humanDecisionNeeded.kind === 'inspect-evidence'
      ? { inspectFirst: ids, chooseObserved: [] } : { chooseObserved: ids, inspectFirst: [] };
    expect(evaluateRuntimeExplanation(outcome.rawOutput, current.context).validation.schemaValid).toBe(false);
    const adapted = evaluateRuntimeExplanation(JSON.stringify({ ...original, humanDecisionNeeded: actions }), current.context);
    expect(adapted.groundingStatus).toBe('accepted');
    expect(adapted.decisionUsefulness?.status).toBe(scenario === 'S05' ? 'fail' : 'pass');
    console.log(JSON.stringify({ scenario, compatibilityReplay: replay.renderedExplanation,
      adaptedDecisionUsefulness: adapted.decisionUsefulness, adaptedRendering: adapted.renderedExplanation }));
  }
});
