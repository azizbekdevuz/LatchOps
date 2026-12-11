import { describe, expect, it } from 'vitest';
import {
  buildReport,
  callSucceeded,
  emptyBatch,
  mergeCalls,
  pendingModes,
  planExplanationScenarios,
  reconcileBatch,
  renderBatchMarkdown,
  scheduleExplanationCalls,
} from './batch-eval';
import type { ModeCallRecord } from './compare-modes';
import { GROQ_GENERATION } from './groq';
import { redactText } from './redact';
import { REVIEW_SCENARIOS } from './scenarios';

function call(overrides: Partial<ModeCallRecord> & Pick<ModeCallRecord, 'mode' | 'validationStatus'>): ModeCallRecord {
  return {
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    countsAsModelEvaluation: overrides.validationStatus !== 'error',
    schemaVersion: 1,
    pipelineVersion: 1,
    schemaValid: overrides.validationStatus !== 'error',
    settings: { ...GROQ_GENERATION },
    evidenceIds: ['E1'],
    factEvidenceIds: ['E1'],
    leakedFactIds: [],
    promptChars: 100,
    rawOutput: overrides.validationStatus === 'error' ? null : '{"schemaVersion":1}',
    resolvedOutput: null,
    validatedOutput: null,
    rejectionReasons: [],
    claimChecks: [],
    unsupportedKeyClaims: 0,
    keyClaims: 2,
    latencyMs: 1000,
    promptTokens: 100,
    outputTokens: 50,
    error: null,
    ...overrides,
  };
}

describe('explanation batch plan', () => {
  it('sends only scenarios that have their own conflict evidence', () => {
    const plans = planExplanationScenarios();
    expect(plans).toHaveLength(21);
    expect(plans.filter((plan) => plan.disposition === 'evaluable').map((plan) => plan.id)).toEqual([
      'S01', 'S03', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S20', 'S21',
    ]);
    expect(plans.find((plan) => plan.id === 'S02')).toMatchObject({ disposition: 'duplicate_evidence', sameEvidenceAs: 'S01' });
    expect(plans.find((plan) => plan.id === 'S04')?.disposition).toBe('duplicate_evidence');
    expect(plans.find((plan) => plan.id === 'S14')?.reason).toMatch(/consent/);
    expect(plans.find((plan) => plan.id === 'S19')?.reason).toMatch(/malformed/);
    expect(plans.filter((plan) => plan.disposition === 'deterministic_control')).toHaveLength(8);
    expect(plans.find((plan) => plan.id === 'S21')?.reason).toMatch(/part of a large conflict/);
  });

  it('does not count a provider error or a rejection as a successful call', () => {
    expect(callSucceeded(call({ mode: 'direct', validationStatus: 'accepted' }))).toBe(true);
    expect(callSucceeded(call({ mode: 'direct', validationStatus: 'rejected', unsupportedKeyClaims: 1 }))).toBe(false);
    expect(callSucceeded(call({ mode: 'rag', validationStatus: 'error', rawOutput: null, error: 'Groq HTTP 400', countsAsModelEvaluation: false }))).toBe(false);
    const kept = mergeCalls(
      [call({ mode: 'direct', validationStatus: 'accepted', outputTokens: 11 })],
      [call({ mode: 'direct', validationStatus: 'error', rawOutput: null, error: 'later failure', outputTokens: 99 })],
    );
    expect(kept[0]?.outputTokens).toBe(11);
    expect(pendingModes(kept)).toEqual(['rag']);
  });

  it('keeps saved calls when the plan is reloaded and does not apply targets to a partial run', () => {
    const saved = emptyBatch();
    const s01 = saved.find((entry) => entry.id === 'S01');
    s01?.calls.push(call({ mode: 'direct', validationStatus: 'accepted' }), call({ mode: 'rag', validationStatus: 'accepted' }));
    const restored = reconcileBatch(saved);
    expect(restored.find((entry) => entry.id === 'S01')?.calls).toHaveLength(2);
    expect(pendingModes(restored.find((entry) => entry.id === 'S01')?.calls)).toEqual([]);
    const report = buildReport({ entries: restored, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(report.coverage.complete).toBe(false);
    expect(report.targets.applicable).toBe(false);
    expect(report.targets.acceptedMet).toBe(false);
    expect(report.metrics.accepted).toBe(2);
    expect(report.metrics.attempted).toBe(2);
  });

  it.each(['groq', 'openrouter'] as const)('scores only accepted and valid %s calls', (provider) => {
    const accepted = call({ provider, mode: 'direct', validationStatus: 'accepted' });
    expect(callSucceeded(accepted)).toBe(true);
    for (const invalid of [
      { provider: 'fixture' },
      { countsAsModelEvaluation: false },
      { validationStatus: 'rejected' as const },
      { error: 'HTTP 429' },
      { rawOutput: '' },
      ...Object.keys(GROQ_GENERATION).map((key) => ({ settings: { ...accepted.settings, [key]: null } })),
    ]) {
      expect(callSucceeded({ ...accepted, ...invalid })).toBe(false);
    }
    expect(callSucceeded({ ...accepted, provider: 'openrouter', schemaValid: false })).toBe(false);

    const [entry] = emptyBatch([REVIEW_SCENARIOS[0]]);
    const rejected = { ...accepted, validationStatus: 'rejected' as const };
    const rag = { ...accepted, mode: 'rag' as const };
    entry.calls = [rag]; // A saved mode with no attempt history.
    entry.attempts = [
      { attemptedAt: 'first', calls: [rejected] },
      { attemptedAt: 'retry', calls: [accepted] },
    ];
    const input = { entries: [entry], generatedAt: 'now', model: accepted.model, seededFrom: null, rateLimitStop: false };
    const report = buildReport({ ...input, provider });
    expect(report.provider).toBe(provider);
    expect(report.metrics).toMatchObject({ attempted: 2, accepted: 2 });
    expect(report.firstPass).toMatchObject({ attempted: 2, accepted: 1, validationRejections: 1 });
    expect(buildReport({ ...input, provider: provider === 'groq' ? 'openrouter' : 'groq' }).metrics.accepted).toBe(0);
  });

  it('applies the academic targets only when every evaluable call was attempted', () => {
    const entries = emptyBatch([REVIEW_SCENARIOS[0]]);
    entries[0]?.calls.push(
      call({ mode: 'direct', validationStatus: 'accepted', keyClaims: 4, unsupportedKeyClaims: 0 }),
      call({ mode: 'rag', validationStatus: 'rejected', keyClaims: 6, unsupportedKeyClaims: 1, rawOutput: '{"ok":false}' }),
    );
    const missed = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(missed.coverage.complete).toBe(true);
    expect(missed.metrics.acceptanceRate).toBe(0.5);
    expect(missed.targets.acceptedMet).toBe(false);
    expect(missed.metrics.unsupportedKeyRate).toBe(0.1);
    expect(missed.targets.unsupportedKeyMet).toBe(true);

    entries[0]!.calls[1] = call({ mode: 'rag', validationStatus: 'accepted', keyClaims: 6, unsupportedKeyClaims: 1 });
    const met = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(met.metrics.acceptanceRate).toBe(1);
    expect(met.targets.acceptedMet).toBe(true);
    expect(met.targets.unsupportedKeyMet).toBe(true);
  });

  it('keeps token counts and redacts a provider key in the report', () => {
    const entries = emptyBatch([REVIEW_SCENARIOS[0]]);
    entries[0]?.calls.push(call({
      mode: 'direct',
      validationStatus: 'error',
      rawOutput: null,
      error: 'failed gsk_abcdefghijklmnopqrstuvwxyz',
      countsAsModelEvaluation: false,
      promptTokens: 2509,
      outputTokens: null,
      latencyMs: null,
    }));
    const report = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: 'docs/submission/results/eval-s01-evidence.json', rateLimitStop: false });
    const text = redactText(`${JSON.stringify(report)}\n${renderBatchMarkdown(report)}`).text;
    expect(text).toContain('prompt tokens 2509');
    expect(text).not.toContain('gsk_abcdefghijklmnopqrstuvwxyz');
    expect(text).toContain('Not sent to the model');
    expect(text).toContain('Provider failures');
    expect(text).toContain('Schema failures');
  });

  it('keeps the first pass and separates span format, unknown ids, and schema failures', () => {
    const entries = emptyBatch([REVIEW_SCENARIOS[0]]);
    const formatted = call({
      mode: 'direct',
      validationStatus: 'rejected',
      unsupportedKeyClaims: 1,
      keyClaims: 1,
      claimChecks: [{ id: 'C1', support: 'unsupported', reasons: ['span is not exactly the cited evidence source: E6'] }],
      validatedOutput: { claims: [{ id: 'C1', key: true }] },
    });
    const accepted = call({ mode: 'rag', validationStatus: 'accepted' });
    entries[0]!.attempts.push({ attemptedAt: 'first', calls: [formatted, accepted] });
    entries[0]!.calls = [formatted, accepted];
    const retried = call({ mode: 'direct', validationStatus: 'accepted', outputTokens: 9 });
    entries[0]!.attempts.push({ attemptedAt: 'second', calls: [retried] });
    entries[0]!.calls = mergeCalls(entries[0]!.calls, [retried]);
    const resumed = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(resumed.firstPass.accepted).toBe(1);
    expect(resumed.firstPass.spanFormatKeyClaims).toBe(1);
    expect(resumed.firstPass.groundingKeyClaims).toBe(0);
    expect(resumed.firstPass.spanFormatRejections).toBe(1);
    expect(resumed.metrics.accepted).toBe(2);
    expect(resumed.metrics.spanFormatKeyClaims).toBe(0);

    const grounding = emptyBatch([REVIEW_SCENARIOS[0]]);
    grounding[0]!.calls.push(
      call({
        mode: 'direct',
        validationStatus: 'rejected',
        claimChecks: [{ id: 'C6', support: 'unsupported', reasons: ['cites IDs not in the provided context: K16'] }],
        validatedOutput: { claims: [{ id: 'C6', key: false }] },
      }),
      call({
        mode: 'rag',
        validationStatus: 'error',
        rawOutput: null,
        countsAsModelEvaluation: false,
        error: 'Groq HTTP 400 code=json_validate_failed missing_properties=claims',
        latencyMs: null,
      }),
    );
    const split = buildReport({ entries: grounding, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(split.metrics.groundingRejections).toBe(1);
    expect(split.metrics.spanFormatRejections).toBe(0);
    expect(split.metrics.schemaFailures).toBe(1);
    expect(split.metrics.providerFailures).toBe(0);
    expect(split.metrics.validationRejections).toBe(1);
  });

  it('does not count a later accepted retry as a first-pass success', () => {
    const entries = emptyBatch([REVIEW_SCENARIOS[0]]);
    const schemaError = call({
      mode: 'direct',
      validationStatus: 'error',
      rawOutput: null,
      countsAsModelEvaluation: false,
      error: 'Groq HTTP 400 code=json_validate_failed missing_properties=claims',
      latencyMs: null,
      promptTokens: null,
      outputTokens: null,
    });
    const accepted = call({ mode: 'rag', validationStatus: 'accepted' });
    entries[0]!.attempts.push({ attemptedAt: 'first', calls: [schemaError, accepted] });
    entries[0]!.calls = [schemaError, accepted];
    const retried = call({ mode: 'direct', validationStatus: 'accepted', outputTokens: 20 });
    entries[0]!.attempts.push({ attemptedAt: 'second', calls: [retried] });
    entries[0]!.calls = mergeCalls(entries[0]!.calls, [retried]);
    const report = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(report.metrics.accepted).toBe(2);
    expect(report.metrics.schemaFailures).toBe(0);
    expect(report.firstPass.accepted).toBe(1);
    expect(report.firstPass.schemaFailures).toBe(1);
    expect(report.scheduling.unattemptedCalls).toBe(0);
    expect(report.scheduling.retryEligibleCalls).toBe(0);
  });

  it('counts the earliest direct and RAG calls once when they start in different batches', () => {
    const entries = emptyBatch([REVIEW_SCENARIOS[0]]);
    const directFirst = call({ mode: 'direct', validationStatus: 'rejected', unsupportedKeyClaims: 1, keyClaims: 1, outputTokens: 11 });
    const ragFirst = call({ mode: 'rag', validationStatus: 'accepted', outputTokens: 22 });
    const directRetry = call({ mode: 'direct', validationStatus: 'accepted', outputTokens: 99 });
    const ragRetry = call({ mode: 'rag', validationStatus: 'rejected', unsupportedKeyClaims: 4, keyClaims: 4, outputTokens: 88 });
    entries[0]!.attempts = [
      { attemptedAt: 'batch-1', calls: [directFirst] },
      { attemptedAt: 'batch-2', calls: [ragFirst] },
      { attemptedAt: 'batch-3', calls: [directRetry, ragRetry] },
    ];
    entries[0]!.calls = mergeCalls(mergeCalls([directFirst], [ragFirst]), [directRetry, ragRetry]);
    const report = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(report.firstPass.attempted).toBe(2);
    expect(report.firstPass.accepted).toBe(1);
    expect(report.firstPass.validationRejections).toBe(1);
    expect(report.firstPass.outputTokens).toBe(33);
    expect(report.firstPass.unsupportedKeyClaims).toBe(1);
    expect(report.metrics.outputTokens).toBe(121);
    const legacy = emptyBatch([REVIEW_SCENARIOS[0]]);
    legacy[0]!.calls = [directFirst, ragFirst];
    const fallback = buildReport({ entries: legacy, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(fallback.firstPass.attempted).toBe(2);
    expect(fallback.firstPass.outputTokens).toBe(33);
  });

  it('scores academic targets from the first attempt and keeps the latest outcome separate', () => {
    const entries = emptyBatch([REVIEW_SCENARIOS[0]]);
    const directFirst = call({ mode: 'direct', validationStatus: 'rejected', unsupportedKeyClaims: 1, keyClaims: 2, outputTokens: 10 });
    const ragFirst = call({ mode: 'rag', validationStatus: 'accepted', unsupportedKeyClaims: 0, keyClaims: 2, outputTokens: 10 });
    const directRetry = call({ mode: 'direct', validationStatus: 'accepted', unsupportedKeyClaims: 0, keyClaims: 2, outputTokens: 10 });
    entries[0]!.attempts = [
      { attemptedAt: 'first', calls: [directFirst, ragFirst] },
      { attemptedAt: 'retry', calls: [directRetry] },
    ];
    entries[0]!.calls = mergeCalls([directFirst, ragFirst], [directRetry]);
    const report = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(report.metrics.accepted).toBe(2);
    expect(report.metrics.acceptanceRate).toBe(1);
    expect(report.metrics.unsupportedKeyRate).toBe(0);
    expect(report.firstPass.accepted).toBe(1);
    expect(report.firstPass.acceptanceRate).toBe(0.5);
    expect(report.firstPass.unsupportedKeyClaims).toBe(1);
    expect(report.firstPass.keyClaimsOnValidOutput).toBe(4);
    expect(report.targets.applicable).toBe(true);
    expect(report.targets.acceptedMet).toBe(false);
    expect(report.targets.unsupportedKeyMet).toBe(false);
    expect(report.targets.reason).toMatch(/first attempt/);
    const markdown = renderBatchMarkdown(report);
    expect(markdown).toMatch(/## Current outcome[\s\S]*Accepted explanations: 2\/2 \(100\.0%\)[\s\S]*## Targets/);
    expect(markdown).toMatch(/## Targets[\s\S]*Accepted explanations: 1\/2 \(50\.0%\)\. Target: at least 80\.0%\. Met: no/);
    expect(markdown).toMatch(/Unsupported key claims on schema-valid output: 1\/4 \(25\.0%\)\. Target: at most 10\.0%\. Met: no/);
    expect(markdown).not.toMatch(/## Targets[\s\S]*Accepted explanations: 2\/2/);
  });

  it('attempts untouched modes across scenarios before any failed mode, and retries nothing by default', () => {
    const entries = emptyBatch();
    const failed = call({ mode: 'direct', validationStatus: 'rejected', error: null });
    const rateLimited = call({
      mode: 'direct',
      validationStatus: 'error',
      rawOutput: null,
      countsAsModelEvaluation: false,
      error: 'Groq HTTP 429 code=rate_limit_exceeded',
      latencyMs: null,
    });
    const accepted = call({ mode: 'rag', validationStatus: 'accepted' });
    const s03 = entries.find((entry) => entry.id === 'S03');
    const s10 = entries.find((entry) => entry.id === 'S10');
    const s11 = entries.find((entry) => entry.id === 'S11');
    s03!.calls = [failed];
    s03!.attempts = [{ attemptedAt: 'first', calls: [failed] }];
    s10!.calls = [rateLimited, accepted];
    s10!.attempts = [{ attemptedAt: 'first', calls: [rateLimited, accepted] }];

    const firstPass = scheduleExplanationCalls(entries);
    expect(firstPass.find((step) => step.id === 'S03')?.modes).toEqual(['rag']);
    expect(firstPass.find((step) => step.id === 'S10')).toBeUndefined();
    expect(firstPass.find((step) => step.id === 'S11')?.modes).toEqual(['direct', 'rag']);
    expect(firstPass.findIndex((step) => step.id === 'S03')).toBeLessThan(firstPass.findIndex((step) => step.id === 'S11'));
    expect(firstPass.some((step) => step.modes.includes('direct') && step.id === 'S03')).toBe(false);
    expect(callSucceeded(failed)).toBe(false);
    expect(callSucceeded(rateLimited)).toBe(false);

    const filled = emptyBatch();
    for (const entry of filled) {
      if (entry.disposition !== 'evaluable') continue;
      const calls = [call({ mode: 'direct', validationStatus: 'error', rawOutput: null, error: 'Groq HTTP 400 code=json_validate_failed', countsAsModelEvaluation: false, latencyMs: null }), accepted];
      entry.calls = calls;
      entry.attempts = [{ attemptedAt: 'first', calls }];
    }
    expect(scheduleExplanationCalls(filled)).toEqual([]);
    const retried = scheduleExplanationCalls(filled, { retry: true });
    expect(retried.every((step) => step.modes.includes('direct') && !step.modes.includes('rag'))).toBe(true);
    expect(retried.map((step) => step.id)).toEqual(['S01', 'S03', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S20', 'S21']);
  });
});
