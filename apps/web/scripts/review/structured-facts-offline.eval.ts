/** From apps/web: vitest run --config vitest.review.config.ts scripts/review/structured-facts-offline.eval.ts */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { replayBenchmarkCall, type ArchivedValidationContext } from '@/lib/review/benchmark-replay';
import { sha256 } from '@/lib/review/canonical';
import type { ModeCallRecord } from '@/lib/review/compare-modes';
import { getScenario } from '@/lib/review/scenarios';
import { evaluateStructuredReview, prepareStructuredReview, STRUCTURED_PIPELINE_VERSION, type StructuredInterpretation } from '@/lib/review/structured-pipeline';

const directory = join(process.cwd(), '..', '..', 'docs', 'submission', 'results', 'benchmarks');
type ArchivedCall = ModeCallRecord & { replay?: ArchivedValidationContext };
interface Archive {
  benchmark: { runStatus: string; promptVariant: string };
  metrics: { accepted: number; attempted: number; unsupportedKeyClaims: number; keyClaimsOnValidOutput: number };
  scenarios: Array<{ id: string; calls: ArchivedCall[] }>;
}

it('compares archived v3 responses with authored structured fixtures, without calling a model', () => {
  const names = readdirSync(directory).filter((name) =>
    /^benchmark-openrouter-openai_gpt-oss-120b-(baseline|few-shot)-2026-12-06T.*\.json$/.test(name)).sort();
  expect(names).toHaveLength(2);
  const archives = names.map((name) => {
    const raw = readFileSync(join(directory, name), 'utf8');
    const saved = JSON.parse(raw) as Archive;
    expect(saved.benchmark.runStatus).toBe('completed');
    const calls = saved.scenarios.flatMap((entry) => entry.calls.map((call) => {
      const replay = replayBenchmarkCall(call);
      if (!replay.report || !call.replay) throw new Error(replay.reason);
      const { context } = call.replay;
      const prepared = prepareStructuredReview({
        incidentId: entry.id, items: context.items, authorizedEvidenceIds: call.evidenceIds,
      });
      const assignments = prepared.facts.filter((fact) => fact.kind === 'assignment');
      const hunks = prepared.facts.filter((fact) => fact.kind === 'hunk');
      const branches = prepared.facts.filter((fact) => fact.kind === 'branch');
      const hunk = hunks.find((fact) => fact.sides.ours.status === 'truncated');
      const focus = assignments.find((fact) => fact.key === (hunk ? 'FLAG_1' : 'provider'));
      if (!focus) throw new Error('Missing expected comparison fact for ' + entry.id);
      const response: StructuredInterpretation = {
        schemaVersion: STRUCTURED_PIPELINE_VERSION,
        interpretation: hunk ? { kind: 'partial-conflict', factIds: [hunk.id] } : { kind: 'competing-values', factIds: [focus.id] },
        risks: [{ kind: hunk ? 'runtime-behavior' : 'integration-behavior', certainty: 'possible', factIds: [focus.id] }],
        uncertainties: hunk ? [{ kind: 'unseen-content', factIds: [hunk.id] }] : [{ kind: 'base-values', factIds: [focus.hunkId] }],
        humanDecisionNeeded: hunk ? { kind: 'inspect-full-conflict', factIds: [hunk.id] } : { kind: 'choose-values', factIds: [focus.id] },
      };
      const mocked = evaluateStructuredReview(JSON.stringify(response), prepared);
      expect(mocked.status, mocked.reasons.join('\n')).toBe('accepted');
      const spec = getScenario(entry.id)!.repo;
      const evidenceText = new Map(prepared.evidence.map((item) => [item.id, item.text]));
      let observedSides = 0;
      let unknownSides = 0;
      let absentSides = 0;
      for (const fact of assignments) {
        for (const side of ['ours', 'theirs'] as const) {
          const value = fact[side];
          if (value.presence === 'unknown') unknownSides++;
          if (value.presence === 'absent') absentSides++;
          if (value.presence !== 'observed') continue;
          observedSides++;
          const { start, end, evidenceId } = value.span;
          const literalLine = evidenceText.get(evidenceId)!.slice(start, end);
          expect(spec[side][fact.path]?.split('\n')).toContain(literalLine);
          expect(literalLine).toMatch(/[:=]/);
          expect(literalLine.split(/[:=]/).at(-1)?.trim().replace(/;$/, '')).toBe(value.value);
        }
      }
      expect(assignments).toHaveLength(hunk ? 44 : 4);
      expect(observedSides).toBe(hunk ? 85 : 8);
      expect(unknownSides).toBe(hunk ? 3 : 0);
      expect(absentSides).toBe(0);
      const rejected = [
        ['foreignFact', { ...response, interpretation: { ...response.interpretation, factIds: ['F' + '0'.repeat(24)] } }],
        ['unrelatedRisk', { ...response, risks: [{ ...response.risks[0], factIds: [focus.hunkId] }] }],
        ['placeholderDecision', { ...response, humanDecisionNeeded: 'true' }],
        ['inventedOrReversedAssignment', { ...response, interpretation: { ...response.interpretation, ours: '2500', theirs: '5000' } }],
        ['unsupportedBranch', { ...response, branch: 'release/not-captured' }],
        ['exactTotal', { ...response, flagTotal: 60 }],
        ['universalCoverage', { ...response, complete: true }],
        ['runbookAsEvidence', { ...response, interpretation: { ...response.interpretation, factIds: ['K6'] } }],
      ] as const;
      const adversarial = Object.fromEntries(rejected.map(([name, data]) => {
        const result = evaluateStructuredReview(JSON.stringify(data), prepared);
        expect(result.status, name).toBe('rejected');
        return [name, result];
      }));
      return {
        scenario: entry.id, mode: call.mode,
        v3: {
          archived: { status: call.validationStatus, schemaValid: call.schemaValid, rejectionReasons: call.rejectionReasons, claimChecks: call.claimChecks },
          replayed: { status: replay.report.status, schemaValid: replay.report.schemaValid, rejectionReasons: replay.report.rejectionReasons, claimChecks: replay.report.claimChecks },
          savedHumanDecision: (call.validatedOutput as { humanDecisionNeeded?: string } | null)?.humanDecisionNeeded,
        },
        structuredMock: {
          status: mocked.status, assignmentFacts: assignments.length, observedSides, unknownSides, absentSides,
          verifiedAgainstFixtureSourceLines: observedSides, hunkFacts: hunks.length, branchFacts: branches.length,
          authoredSections: response, question: mocked.status === 'accepted' ? mocked.explanation.humanDecision.question : undefined, adversarial,
        },
      };
    }));
    return { file: name, sha256: sha256(raw), variant: saved.benchmark.promptVariant, modelMetrics: saved.metrics, calls };
  });
  const report = {
    kind: 'offline-architecture-comparison',
    modelCalls: 0,
    versions: { legacy: 'v3', prototype: STRUCTURED_PIPELINE_VERSION },
    methodology: 'v3 replays actual December 6 model outputs against hash-verified archive context. The structured pipeline uses hand-authored outputs plus adversarial mutations, not model performance. Observed values and sides are cross-checked against the scenario fixture and exact redacted evidence lines.',
    archives,
  };
  const output = process.env.REVIEW_STRUCTURED_ANALYSIS_OUTPUT;
  if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}, 30_000);
