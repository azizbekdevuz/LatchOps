/** Replays archived responses only. Set REVIEW_PREMIUM_AUDIT_WRITE=1 to publish a new audit. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { replayBenchmarkCall, type ArchivedValidationContext } from '@/lib/review/benchmark-replay';
import { hashValue, sha256 } from '@/lib/review/canonical';
import type { ExperimentCapture } from '@/lib/review/experiment';
import type { BuiltPrompt } from '@/lib/review/prompt';
import { getScenario } from '@/lib/review/scenarios';
import type { StructuredGitFact } from '@/lib/review/structured-facts';
import { evaluateStructuredReview, renderStructuredExplanation } from '@/lib/review/structured-pipeline';

const names = ['bb3fcf49-a470-4700-8802-ff6ce3576546', 'c46a5b1f-0b2d-47ca-af70-5bdaf02c9a48'];
const directory = resolve('../../docs/submission/results/benchmarks');
type Archive = {
  captured: Record<string, ExperimentCapture>;
  cases: Array<{
    id: string; scenario: string; mode: string; pipeline: string; target: { model: string }; evidenceHash: string;
    facts: StructuredGitFact[]; authorizedFactIds: string[]; prompt: BuiltPrompt; promptSha256: string; sentSchema: unknown; schemaSha256: string;
    outcome: {
      status: string; rawOutput: string; rawOutputSha256: string; estimatedCostUsd: number; jsonParsed: boolean;
      validation: { validation: { schemaValid: boolean; reasons?: string[]; rejectionReasons?: string[] }; replay: ArchivedValidationContext | null };
    };
  }>;
};

it('replays the frozen paid campaign and independently checks archived assignment lines', () => {
  const archives = names.map((id) => {
    const file = 'experiment-' + id + '.json';
    const bytes = readFileSync(resolve(directory, file), 'utf8');
    const saved = JSON.parse(bytes) as Archive;
    const cases = saved.cases.map((entry) => {
      const outcome = entry.outcome;
      const captured = saved.captured[entry.scenario];
      expect(sha256(outcome.rawOutput)).toBe(outcome.rawOutputSha256);
      expect(hashValue(captured.evidence)).toBe(entry.evidenceHash);
      expect(hashValue(entry.prompt)).toBe(entry.promptSha256);
      expect(hashValue(entry.sentSchema)).toBe(entry.schemaSha256);
      let replayed;
      let rendered: string | null = null;
      let evidenceAudit: unknown = null;
      if (entry.pipeline === 'v3') {
        const replay = replayBenchmarkCall({ pipelineVersion: 3, rawOutput: outcome.rawOutput, evidenceIds: entry.prompt.evidenceIds, replay: outcome.validation.replay ?? undefined });
        expect(outcome.validation.replay?.context.items).toEqual(captured.evidence.items);
        if (!replay.report) throw new Error(replay.reason ?? 'No replay report');
        replayed = replay.report;
      } else {
        expect(JSON.parse(entry.prompt.user).facts).toEqual(entry.facts);
        expect(entry.authorizedFactIds).toEqual(entry.facts.map((fact) => fact.id));
        const context = { facts: entry.facts, evidence: captured.evidence.items.filter((item) => entry.prompt.evidenceIds.includes(item.id)) };
        replayed = evaluateStructuredReview(outcome.rawOutput, context);
        expect(replayed.status).toBe(outcome.status);
        rendered = renderStructuredExplanation(context, replayed);
        const fixture = getScenario(entry.scenario)!.repo;
        const unknown: string[] = [];
        let exactObservedSides = 0;
        for (const fact of entry.facts.filter((item) => item.kind === 'assignment')) {
          for (const side of ['ours', 'theirs'] as const) {
            const value = fact[side];
            if (value.presence === 'unknown') unknown.push(fact.path + ' ' + fact.key + ' ' + side);
            if (value.presence !== 'observed') continue;
            const item = context.evidence.find((evidence) => evidence.id === value.span.evidenceId);
            if (!item) throw new Error('Unauthorized evidence for observed fact');
            const line = item.text.slice(value.span.start, value.span.end);
            expect(fixture[side][fact.path]?.split('\n')).toContain(line);
            expect(line.startsWith(fact.key) || line.startsWith('export const ' + fact.key)).toBe(true);
            expect(line.replace(/^.*?[=:]\s*/, '').replace(/;$/, '')).toBe(value.value);
            exactObservedSides++;
          }
        }
        evidenceAudit = { exactObservedSides, unknown, omittedPaths: captured.evidence.coverage.rawUnmerged - captured.evidence.coverage.captured };
      }
      expect(replayed.schemaValid).toBe(outcome.validation.validation.schemaValid);
      return {
        id: entry.id, scenario: entry.scenario, mode: entry.mode, model: entry.target.model, pipeline: entry.pipeline,
        rawOutputSha256: outcome.rawOutputSha256, estimatedCostUsd: outcome.estimatedCostUsd,
        original: { verdict: outcome.status, report: outcome.validation.validation }, replayed, evidenceAudit, rendered,
      };
    });
    return { file, sha256: sha256(bytes), cases };
  });
  expect(archives.map((archive) => archive.cases.length)).toEqual([8, 6]);
  const all = archives.flatMap((archive) => archive.cases);
  const result = {
    kind: 'offline-premium-campaign-audit', newApiCalls: 0, archivedApiCalls: all.length,
    estimatedHistoricalCostUsd: all.reduce((sum, entry) => sum + entry.estimatedCostUsd, 0),
    method: 'Replayed the original provider responses. Structured assignment lines were independently compared against both the archived evidence span and the original fixture side.',
    currentFingerprints: Object.fromEntries(['validate.ts', 'pipeline-v3.ts', 'structured-pipeline.ts'].map((file) => [
      file, sha256(readFileSync(resolve('src/lib/review', file), 'utf8')),
    ])),
    archives,
  };
  if (process.env.REVIEW_PREMIUM_AUDIT_WRITE === '1') {
    writeFileSync(resolve(directory, 'premium-campaign-audit-2026-12-07.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  }
});
