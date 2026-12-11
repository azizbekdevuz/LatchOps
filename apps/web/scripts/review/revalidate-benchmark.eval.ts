/** From apps/web, set REVIEW_REPLAY_INPUT and REVIEW_REPLAY_OUTPUT to distinct JSON paths.
 * Run with vitest run --config vitest.review.config.ts scripts/review/revalidate-benchmark.eval.ts.
 * This harness has no model provider or network step.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { it } from 'vitest';
import { replayBenchmarkCall, type ArchivedValidationContext } from '@/lib/review/benchmark-replay';
import { callSucceeded, type BatchReport } from '@/lib/review/batch-eval';
import { hashValue, sha256 } from '@/lib/review/canonical';
import type { ModeCallRecord } from '@/lib/review/compare-modes';
import { buildEvidence } from '@/lib/review/evidence';
import { captureState, createReviewWorkspace, materializeRepo } from '@/lib/review/isolated';
import { buildPrompt } from '@/lib/review/prompt';
import { getScenario } from '@/lib/review/scenarios';

type SavedCall = ModeCallRecord & { replay?: ArchivedValidationContext };
type SavedBenchmark = Omit<BatchReport, 'scenarios'> & {
  benchmark: { runId: string; runStatus: string; requestedProvider: BatchReport['provider']; pipeline: number };
  scenarios: Array<{ id: string; calls: SavedCall[] }>;
};

async function fixtureDiagnostics(id: string, calls: SavedCall[]) {
  const scenario = getScenario(id);
  if (!scenario) return { problem: 'No local scenario fixture.' };
  const workspace = createReviewWorkspace();
  try {
    await materializeRepo(workspace, scenario.repo);
    const { evidence, evidenceHash } = buildEvidence(await captureState(workspace));
    return {
      candidateEvidenceSha256: evidenceHash,
      comparisons: calls.map((call) => {
        const prompt = buildPrompt(evidence.items, call.mode, { pipeline: 3, promptVariant: call.promptVariant });
        return {
          mode: call.mode,
          evidenceIdsMatch: JSON.stringify(prompt.evidenceIds) === JSON.stringify(call.evidenceIds),
          factEvidenceIdsMatch: JSON.stringify(prompt.factEvidenceIds) === JSON.stringify(call.factEvidenceIds),
          savedPromptChars: call.promptChars,
          candidatePromptChars: prompt.user.length,
          candidateContextIds: prompt.contextIds,
        };
      }),
    };
  } catch (error) {
    return { problem: error instanceof Error ? error.message.replaceAll(workspace.repoRoot, '<fixture>') : String(error) };
  } finally {
    await workspace.dispose();
  }
}

const input = process.env.REVIEW_REPLAY_INPUT;
const output = process.env.REVIEW_REPLAY_OUTPUT;

it.skipIf(!input && !output)('revalidates archived benchmark outputs offline', async () => {
  if (!input || !output || resolve(input) === resolve(output)) throw new Error('Use separate input and output paths.');
  const source = readFileSync(input, 'utf8');
  const saved = JSON.parse(source) as SavedBenchmark;
  if (saved.benchmark.pipeline !== 3) throw new Error('Expected a v3 benchmark.');
  const validatorFiles = ['types.ts', 'facts.ts', 'resolve-spans.ts', 'validate.ts', 'pipeline-v3.ts', 'redact.ts'];
  const hashes = Object.fromEntries(validatorFiles.map((file) => [file, sha256(readFileSync(resolve('src/lib/review', file), 'utf8'))]));
  const diagnostics = {};
  const calls = [];
  for (const entry of saved.scenarios) {
    if (entry.calls.some((call) => !call.replay)) {
      Object.assign(diagnostics, { [entry.id]: await fixtureDiagnostics(entry.id, entry.calls) });
    }
    for (const call of entry.calls) {
      const { report, reason } = replayBenchmarkCall(call);
      const originalAccepted = callSucceeded(call, saved.benchmark.requestedProvider);
      const accepted = report ? callSucceeded({ ...call, validationStatus: report.status, schemaValid: report.schemaValid }, saved.benchmark.requestedProvider) : null;
      calls.push({
        scenario: entry.id, mode: call.mode, rawOutputSha256: call.rawOutput === null ? null : sha256(call.rawOutput),
        original: { verdict: call.validationStatus, schemaValid: call.schemaValid, claimChecks: call.claimChecks, rejectionReasons: call.rejectionReasons, accepted: originalAccepted },
        revalidated: report ? { verdict: report.status, schemaValid: report.schemaValid, claimChecks: report.claimChecks, rejectionReasons: report.rejectionReasons, accepted } : null,
        verdictChanged: report ? report.status !== call.validationStatus : null,
        reason: reason ?? (report?.status === call.validationStatus ? 'Verdict unchanged.' : 'Verdict changed under the current validator with the archived context. See the before/after claim checks and rejection reasons.'),
      });
    }
  }
  const replayed = calls.filter((call) => call.revalidated !== null);
  const originalAccepted = calls.filter((call) => call.original.accepted).length;
  const accepted = replayed.filter((call) => call.revalidated?.accepted).length;
  const complete = saved.benchmark.runStatus === 'completed' && saved.coverage.complete && calls.length > 0;
  const comparable = complete && replayed.length === calls.length;
  const analysis = {
    kind: 'offline-validator-revalidation',
    modelCalls: 0,
    source: { file: basename(input), sha256: sha256(source), ...saved.benchmark, storedAcceptanceRate: saved.metrics.acceptanceRate },
    validator: { pipeline: 3, revisionSha256: hashValue(hashes), files: hashes },
    aggregate: {
      original: { accepted: originalAccepted, attempted: calls.length, acceptanceRate: calls.length ? originalAccepted / calls.length : null },
      revalidated: { accepted: replayed.length ? accepted : null, evaluated: replayed.length, missing: calls.length - replayed.length, acceptanceRate: comparable ? accepted / calls.length : null },
    },
    fixtureDiagnostics: diagnostics,
    calls,
  };
  writeFileSync(output, JSON.stringify(analysis, null, 2) + '\n', { flag: 'wx' });
}, 180_000);
