/** Offline only. Set REVIEW_ARCHITECTURE_REPLAY_WRITE=1 to publish a new analysis and blind packet. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { type ArchivedValidationContext, replayBenchmarkCall } from '@/lib/review/benchmark-replay';
import { hashValue, sha256 } from '@/lib/review/canonical';
import { prepareExperimentCase, renderV3Explanation, type ExperimentCapture } from '@/lib/review/experiment';
import { groqResponseFormat } from '@/lib/review/groq';
import type { BuiltPrompt } from '@/lib/review/prompt';
import type { StructuredGitFact } from '@/lib/review/structured-facts';
import {
  evaluateStructuredReview, ORIGINAL_STRUCTURED_PROMPT, renderStructuredExplanation, STRUCTURED_PROMPT_REVISION,
} from '@/lib/review/structured-pipeline';
import type { EvidenceItem, KnowledgeChunk } from '@/lib/review/types';
import { validatePipelineV3 } from '@/lib/review/pipeline-v3';

const RUN = '138f16ae-64c1-47c0-9e7b-7e0247e4473d';
const directory = resolve('../../docs/submission/results/benchmarks');
type ArchivedCase = {
  id: string;
  scenario: string;
  pipeline: 'v3' | 'structured-facts-v1';
  mode: 'direct' | 'rag';
  promptVariant: 'baseline' | 'few-shot' | null;
  evidenceHash: string;
  facts: StructuredGitFact[];
  authorizedFactIds: string[];
  prompt: BuiltPrompt;
  outputSchema: unknown;
  sentSchema: unknown;
  schemaSha256: string;
  outcome: {
    status: string; jsonParsed: boolean; rawOutput: string; rawOutputSha256: string; estimatedCostUsd: number;
    validation: { validation: { schemaValid: boolean; rejectionReasons?: string[]; reasons?: string[] }; replay: ArchivedValidationContext | null };
  };
};

function promptHashes(prompt: BuiltPrompt) {
  return { systemSha256: sha256(prompt.system), userSha256: sha256(prompt.user), promptSha256: hashValue(prompt) };
}

it('replays the four immutable pilot outputs without model transport', () => {
  const sourceName = 'experiment-' + RUN + '.json';
  const packetName = 'experiment-review-' + RUN + '.json';
  const sourceBytes = readFileSync(resolve(directory, sourceName), 'utf8');
  const packetBytes = readFileSync(resolve(directory, packetName), 'utf8');
  const source = JSON.parse(sourceBytes) as {
    runId: string; status: string; dryRun: boolean; fingerprints: Record<string, string>;
    captured: Record<string, ExperimentCapture>; knowledge: KnowledgeChunk[]; cases: ArchivedCase[];
  };
  const packet = JSON.parse(packetBytes) as {
    rubric: string; cases: Array<{ id: string; explanation: string; evidence: EvidenceItem[]; assessment: Record<string, unknown> }>;
  };
  expect(source).toMatchObject({ runId: RUN, status: 'completed', dryRun: false });
  expect(source.cases).toHaveLength(4);
  const cases = source.cases.map((entry) => {
    const captured = source.captured[entry.scenario];
    expect(hashValue(captured.evidence)).toBe(entry.evidenceHash);
    expect(captured.evidenceHash).toBe(entry.evidenceHash);
    expect(sha256(entry.outcome.rawOutput)).toBe(entry.outcome.rawOutputSha256);
    expect(hashValue(entry.sentSchema)).toBe(entry.schemaSha256);

    const frozen = prepareExperimentCase(captured, entry.scenario, entry.mode, entry.pipeline, entry.promptVariant ?? 'baseline', ORIGINAL_STRUCTURED_PROMPT);
    expect(frozen.prompt).toEqual(entry.prompt);
    expect(frozen.structured.facts).toEqual(entry.facts);
    expect(frozen.schema).toEqual(entry.outputSchema);
    const revised = prepareExperimentCase(captured, entry.scenario, entry.mode, entry.pipeline, entry.promptVariant ?? 'baseline', STRUCTURED_PROMPT_REVISION);
    expect(revised.prompt.evidenceIds).toEqual(entry.prompt.evidenceIds);
    expect(revised.structured.facts).toEqual(entry.facts);
    expect(revised.schema).toEqual(entry.outputSchema);
    expect(groqResponseFormat(revised.schema).json_schema.schema).toEqual(entry.sentSchema);

    let result;
    let developerFacingExplanation;
    let rejectedReferences: unknown[] = [];
    if (entry.pipeline === 'v3') {
      const archive = entry.outcome.validation.replay;
      if (!archive) throw new Error('Missing original v3 validation context');
      expect(archive.context.items).toEqual(captured.evidence.items);
      expect(archive.context.plan).toEqual(captured.plan);
      expect(archive.context.signals).toEqual(captured.signals);
      expect(archive.context.knowledge).toEqual(source.knowledge);
      expect(archive.context.prompt.contextIds).toEqual(entry.prompt.contextIds);
      const replay = replayBenchmarkCall({
        rawOutput: entry.outcome.rawOutput, pipelineVersion: 3, evidenceIds: entry.prompt.evidenceIds, replay: archive,
      });
      if (!replay.report) throw new Error(replay.reason ?? 'Unable to verify original validation context');
      result = replay.report;
      const output = validatePipelineV3(entry.outcome.rawOutput, archive.context).output;
      developerFacingExplanation = output ? renderV3Explanation(output) : 'No structured explanation is available.';
    } else {
      expect(entry.authorizedFactIds).toEqual(entry.facts.map((fact) => fact.id));
      expect(JSON.parse(entry.prompt.user).facts).toEqual(entry.facts);
      const authorized = new Set(entry.prompt.evidenceIds);
      expect(entry.facts.every((fact) => authorized.has(fact.evidenceId))).toBe(true);
      const context = { facts: entry.facts, evidence: captured.evidence.items.filter((item) => authorized.has(item.id)) };
      result = evaluateStructuredReview(entry.outcome.rawOutput, context);
      expect(result.status).toBe(entry.outcome.status);
      expect(result.reasons).toEqual(entry.outcome.validation.validation.reasons);
      const selected = JSON.parse(entry.outcome.rawOutput) as Record<string, string | Array<{ kind: string; factIds: string[] }> | { kind: string; factIds: string[] }>;
      const eligibility = JSON.parse(revised.prompt.user).eligibleFactIds as Record<string, Record<string, string[]>>;
      rejectedReferences = Object.entries(selected).flatMap(([section, value]) => typeof value === 'string' ? [] :
        [value].flat().flatMap(({ kind, factIds }) => factIds.filter((id) => !eligibility[section][kind].includes(id)).map((id) => ({
          section, kind, rejectedFact: entry.facts.find((fact) => fact.id === id),
          eligibleIds: eligibility[section][kind],
        }))));
      expect(rejectedReferences).toHaveLength(result.reasons.length);
      developerFacingExplanation = renderStructuredExplanation(context, result);
    }
    expect(result.schemaValid).toBe(true);
    return {
      id: entry.id, scenario: entry.scenario, mode: entry.mode, pipeline: entry.pipeline, evidenceSha256: entry.evidenceHash,
      rawOutputSha256: entry.outcome.rawOutputSha256,
      original: {
        jsonParsed: entry.outcome.jsonParsed, verdict: entry.outcome.status, validation: entry.outcome.validation.validation,
        ...promptHashes(entry.prompt), outputSchemaSha256: hashValue(entry.outputSchema), wireSchemaSha256: entry.schemaSha256,
        estimatedCostUsd: entry.outcome.estimatedCostUsd,
      },
      replayed: { verdict: result.status, validation: result, rejectedReferences },
      futurePromptOnly: {
        revision: revised.structuredPromptRevision, ...promptHashes(revised.prompt),
        outputSchemaSha256: hashValue(revised.schema),
        wireSchemaSha256: hashValue(groqResponseFormat(revised.schema).json_schema.schema),
      },
      developerFacingExplanation,
    };
  });
  expect(cases.map(({ pipeline, replayed }) => [pipeline, replayed.verdict])).toEqual([
    ['v3', 'accepted'], ['structured-facts-v1', 'rejected'], ['v3', 'accepted'], ['structured-facts-v1', 'rejected'],
  ]);
  const files = ['facts.ts', 'validate.ts', 'resolve-spans.ts', 'pipeline-v3.ts', 'structured-facts.ts', 'structured-pipeline.ts', 'prompt.ts', 'experiment.ts'];
  const report = {
    kind: 'offline-corrected-validator-replay',
    source: { runId: RUN, archive: sourceName, archiveSha256: sha256(sourceBytes), blindPacket: packetName, blindPacketSha256: sha256(packetBytes), fingerprints: source.fingerprints },
    currentFingerprints: Object.fromEntries(files.map((file) => [file, sha256(readFileSync(resolve('src/lib/review', file), 'utf8'))])),
    modelCalls: 0, additionalCostUsd: 0,
    originalEstimatedCostUsd: cases.reduce((sum, entry) => sum + entry.original.estimatedCostUsd, 0),
    originalAccepted: cases.filter((entry) => entry.original.verdict === 'accepted').length,
    replayedAccepted: cases.filter((entry) => entry.replayed.verdict === 'accepted').length,
    total: cases.length,
    methodology: 'Replayed exact archived responses and original authorized contexts. Future prompt hashes are separate from replay verdicts. Automated acceptance does not establish factual correctness.',
    cases,
  };
  const review = {
    rubric: packet.rubric,
    cases: packet.cases.map((row) => {
      const result = cases.find((entry) => entry.id === row.id);
      if (!result) throw new Error('Blind packet case missing from replay');
      expect(row.evidence).toEqual(source.captured[result.scenario].evidence.items);
      return { ...row, explanation: result.developerFacingExplanation };
    }),
  };
  expect(review.cases).toHaveLength(cases.length);
  if (process.env.REVIEW_ARCHITECTURE_REPLAY_WRITE === '1') {
    writeFileSync(resolve(directory, 'revalidation-' + RUN + '.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    writeFileSync(resolve(directory, 'revalidation-review-' + RUN + '.json'), JSON.stringify(review, null, 2) + '\n', { flag: 'wx' });
  }
});
