import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { hashValue, sha256 } from '@/lib/review/canonical';
import { evaluateRuntimeExplanation, prepareRuntimeExplanation } from '@/lib/review/runtime-explanation';
import type { runExperiment } from '@/lib/review/experiment';
import { unseenDecisionFixtures } from './unseen-decision-fixtures';

const path = '../../docs/submission/results/benchmarks/unseen-decisions-v1-freeze.json';
const livePath = '../../docs/submission/results/benchmarks/experiment-5a8e0133-8300-4836-b528-5e0064d40637.json';

it.skipIf(!existsSync(path))('verifies frozen source renderings and keeps an unrepresentable case in the denominator', () => {
  const freeze = JSON.parse(readFileSync(path, 'utf8')) as Awaited<ReturnType<typeof runExperiment>>['report'];
  expect(freeze.cases).toHaveLength(20);
  for (const row of freeze.cases) {
    const capture = freeze.captured[row.scenario];
    const prep = prepareRuntimeExplanation(row.scenario + ':' + capture.evidenceHash, capture.evidence, 'direct');
    const result = evaluateRuntimeExplanation('', prep.context);
    expect(row.outcome).toBeNull();
    for (const item of unseenDecisionFixtures.find((fixture) => fixture.id === row.scenario)!.items) {
      for (const requirement of item.rendered) {
        expect(result.renderedExplanation, row.scenario).toContain(requirement);
      }
    }
    expect(prep.context.canGenerate, row.scenario).toBe(row.scenario !== 'S32');
  }
});

it.skipIf(!existsSync(livePath))('replays every frozen unseen verdict and rendering without model transport', () => {
  const report = JSON.parse(readFileSync(livePath, 'utf8')) as Awaited<ReturnType<typeof runExperiment>>['report'];
  expect(report.cases).toHaveLength(20);
  for (const row of report.cases) {
    const capture = report.captured[row.scenario];
    const outcome = row.outcome;
    const archived = outcome?.validation;
    if (!outcome || !archived || !('groundingStatus' in archived)) throw new Error('Missing archived runtime validation for ' + row.scenario);
    expect(hashValue(capture.evidence), row.scenario).toBe(row.evidenceHash);
    expect(hashValue(row.prompt), row.scenario).toBe(row.promptSha256);
    const prep = prepareRuntimeExplanation(row.scenario + ':' + row.evidenceHash, capture.evidence, row.mode);
    expect(prep.prompt, row.scenario).toMatchObject({ user: row.prompt.user, evidenceIds: row.prompt.evidenceIds });
    expect(prep.context.facts, row.scenario).toEqual(row.facts);
    expect(prep.schema, row.scenario).toEqual(row.outputSchema);
    if (outcome.rawOutput !== null) expect(sha256(outcome.rawOutput), row.scenario).toBe(outcome.rawOutputSha256);
    else expect(outcome.status, row.scenario).toBe('inspection');

    const replay = evaluateRuntimeExplanation(outcome.rawOutput ?? '', prep.context);
    expect(replay.validation, row.scenario).toEqual(archived.validation);
    expect(replay.groundingStatus, row.scenario).toBe(archived.groundingStatus);
    expect(replay.decisionUsefulness ?? null, row.scenario).toEqual(archived.decisionUsefulness ?? null);
    expect(replay.renderedExplanation, row.scenario).toBe(archived.renderedExplanation);
  }
  const failed = report.cases.filter((row) => row.outcome?.status === 'rejected');
  expect(failed.map((row) => row.scenario)).toEqual(['S33', 'S41']);
  for (const row of failed) {
    expect(row.outcome?.validation?.validation).toMatchObject({ reasons: ['uncertainties: too_big'] });
  }
});
