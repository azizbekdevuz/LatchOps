/** Offline replay of immutable raw output, with the original redacted evidence only. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { hashValue, sha256 } from '@/lib/review/canonical';
import { type ExperimentCapture, type runExperiment } from '@/lib/review/experiment';
import { evaluateStructuredReview, prepareStructuredReview, renderStructuredExplanation, STRUCTURED_EVIDENCE_REVISION, STRUCTURED_PROMPT_REVISION } from '@/lib/review/structured-pipeline';

const id = 'a758a73e-e996-48b0-ac15-b0bac474344c';
const archive = 'experiment-' + id + '.json';
const directory = resolve('../../docs/submission/results/benchmarks');

it('replays all six held-out outputs without transport or adding evidence', () => {
  const bytes = readFileSync(resolve(directory, archive), 'utf8');
  const original = JSON.parse(bytes) as Awaited<ReturnType<typeof runExperiment>>['report'];
  expect(sha256(bytes)).toBe('32ce2bede7dc0efc0feebf25efbcb57a9bc016b3dc836e640ef2367e5f87705c');
  expect(original.cases.map((entry) => entry.scenario)).toEqual(['S05', 'S07', 'S08', 'S09', 'S20', 'S11']);
  const cases = original.cases.map((entry) => {
    const capture: ExperimentCapture = original.captured[entry.scenario];
    const raw = entry.outcome?.rawOutput;
    if (typeof raw !== 'string') throw new Error('Original model output is missing');
    expect(sha256(raw)).toBe(entry.outcome?.rawOutputSha256);
    expect(hashValue(capture.evidence)).toBe(entry.evidenceHash);
    expect(hashValue(entry.sentSchema)).toBe(entry.schemaSha256);
    const input = { incidentId: entry.scenario + ':' + entry.evidenceHash, items: capture.evidence.items,
      authorizedEvidenceIds: entry.prompt.evidenceIds };
    const frozen = prepareStructuredReview(input, STRUCTURED_PROMPT_REVISION);
    expect(frozen.facts).toEqual(entry.facts);
    expect(frozen.prompt).toEqual({ system: entry.prompt.system, user: entry.prompt.user });
    const saved = evaluateStructuredReview(raw, frozen);
    expect(saved).toEqual(entry.outcome?.validation?.validation);
    const context = prepareStructuredReview(input, STRUCTURED_EVIDENCE_REVISION);
    expect(context.facts.every((fact) => input.authorizedEvidenceIds.includes(fact.evidenceId))).toBe(true);
    const result = evaluateStructuredReview(raw, context);
    return {
      scenario: entry.scenario, caseId: entry.id, evidenceSha256: entry.evidenceHash, rawOutputSha256: sha256(raw),
      original: { verdict: saved.status, schemaValid: saved.schemaValid, reasons: saved.reasons },
      replay: { verdict: result.status, schemaValid: result.schemaValid, reasons: result.reasons },
      revisedFacts: context.facts, revisedRendering: renderStructuredExplanation(context, result),
    };
  });
  expect(cases.map((entry) => entry.replay.verdict)).toEqual(cases.map((entry) => entry.original.verdict));
  expect(cases[0].revisedRendering).toContain('DB_POOL');
  expect(cases[1].revisedRendering).toContain('결제가 정상적으로 완료되었습니다.');
  expect(cases[3].revisedRendering).toContain('theirs unknown');
  expect(cases[4].revisedRendering).toContain('v2.0 beta');
  expect(cases[5].revisedRendering).toContain('all omitted unmerged paths');
  if (process.env.REVIEW_HELD_OUT_REPLAY_WRITE === '1') {
    const report = { kind: 'offline-validator-replay', originalRun: id, originalArchiveSha256: sha256(bytes),
      revision: STRUCTURED_EVIDENCE_REVISION, newInferenceCalls: 0, addedEvidence: false,
      note: 'Old outputs cannot select the new categories. Legacy S09 index stages were never archived and remain unknown.', cases };
    writeFileSync(resolve(directory, 'replay-held-out-evidence-v2-' + id + '.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
});
