import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { describe, expect, it, vi } from 'vitest';
import { builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { buildEvidence } from './evidence';
import { hashValue } from './canonical';
import { accountFor, createExperimentLedger, reserveFor } from './experiment-budget';
import { parseExperimentConfig, prepareExperimentCase, runExperiment } from './experiment';
import type { LlmResult } from './llm';
import { STRUCTURED_EVIDENCE_REVISION, STRUCTURED_PIPELINE_VERSION } from './structured-pipeline';

const prices = { inputUsdPerMillion: 1, outputUsdPerMillion: 2, source: 'https://example.test/pricing' };
const targets = [{ provider: 'openai', model: 'a', prices }, { provider: 'anthropic', model: 'b', prices }];
const fixture = builtInBrokenSnapshot();
const signals = computeRepoSignals(fixture);
const plan = generateRecoveryPlan({ snapshot: fixture, signals });
const captured = { ...buildEvidence({ snapshot: fixture, signals, plan }), signals, plan };
const options = { live: true, capsConfirmed: true, capture: async () => captured, fingerprints: { fixture: 'test' } };
function config(extra: Record<string, unknown> = {}) {
  return parseExperimentConfig({
    providers: targets, scenarios: ['S03'], modes: ['direct'], pipelines: ['v3', 'structured-facts-v1'],
    externalCapsUsd: { openai: 0.2, anthropic: 0.2 }, ...extra,
  });
}

function usage(overrides: Partial<LlmResult> = {}): LlmResult {
  return { provider: 'openai', model: 'a', actualModel: 'a', raw: '{}', latencyMs: 100, promptTokens: 100, outputTokens: 200, reasoningTokens: 70, stopReason: 'completed', ...overrides };
}

describe('experiment reservations', () => {
  it('keeps failed reservations charged and protects the aggregate budget and request count', () => {
    const first = createExperimentLedger(0.5, 3);
    const reservation = { inputTokenCeiling: 100, outputTokenCeiling: 100, reservedNanoUsd: 210_000_000 };
    first.reserve(reservation);
    expect(() => first.reserve(reservation)).toThrow(/spending guard/);
    expect(first.totals).toEqual({ requests: 1, reservedUsd: 0.21, projectedLimitUsd: 0.4 });
    const second = createExperimentLedger(0.5, 1);
    second.reserve({ ...reservation, reservedNanoUsd: 0 });
    expect(() => second.reserve({ ...reservation, reservedNanoUsd: 0 })).toThrow(/request limit/);
  });

  it('prices reasoning once, preserves provider cost, and fails closed on unpriced or excessive usage', () => {
    const reservation = reserveFor({ user: 'hello' }, 300, prices, false)!;
    expect(reservation.inputTokenCeiling).toBeGreaterThan(2048);
    expect(reserveFor({}, 300, null, false)).toBeNull();
    expect(accountFor(usage(), reservation, prices)).toEqual({ estimatedCostUsd: 0.0005, billingError: null });
    expect(accountFor(usage({ provider: 'openrouter', costUsd: 0.001 }), reservation, prices).estimatedCostUsd).toBe(0.001);
    expect(accountFor(usage({ provider: 'anthropic', cacheReadTokens: 20 }), reservation, { ...prices, cacheReadUsdPerMillion: 0.2 }))
      .toEqual({ estimatedCostUsd: 0.000484, billingError: null });
    for (const invalid of [usage({ outputTokens: null }), usage({ promptTokens: 10000 }), usage({ cacheWriteTokens: 1 }),
      usage({ reasoningTokens: 201 }), usage({ provider: 'openrouter', costUsd: null }), usage({ outputTokens: 301 })]) {
      expect(accountFor(invalid, reservation, prices).billingError).toBeTruthy();
    }
  });
});

describe('guarded experiment', () => {
  it('leaves unsupported evidence in the denominator without opening a provider or reserving money', async () => {
    const evidence = { ...captured.evidence, items: captured.evidence.items.filter((item) => item.kind !== 'conflict') };
    const provider = vi.fn(() => { throw new Error('must not open an inference provider'); });
    const { report, review } = await runExperiment({ ...options, provider,
      capture: async () => ({ ...captured, evidence, evidenceHash: hashValue(evidence) }),
      config: config({ providers: [targets[0]], pipelines: ['structured-facts-v1'], structuredPromptRevision: STRUCTURED_EVIDENCE_REVISION }),
    });
    expect(provider).not.toHaveBeenCalled();
    expect(report.projection).toMatchObject({ requests: 0, reservedUsd: 0 });
    expect(report.groups[0]).toMatchObject({ planned: 1, attempted: 0, accepted: 0, inspectionOnly: 1 });
    expect(review.cases[0].explanation).toMatch(/No validated model interpretation/);
  });

  it('applies RAG authorization without changing the structured wire prompt when only commit evidence is removed', () => {
    const items = [...captured.evidence.items, {
      id: 'E999', kind: 'commit' as const, label: 'Chronicle', text: 'zebra xylophone',
      source: 'snapshot.recentLog[99]', untrusted: true,
    }];
    const capture = { ...captured, evidence: { ...captured.evidence, items } };
    const direct = prepareExperimentCase(capture, 'S03', 'direct', 'structured-facts-v1', 'baseline');
    const rag = prepareExperimentCase(capture, 'S03', 'rag', 'structured-facts-v1', 'baseline');
    expect(direct.prompt.evidenceIds).toContain('E999');
    expect(rag.prompt.evidenceIds).not.toContain('E999');
    expect(rag.prompt.retrievalQuery).toBeTruthy();
    expect(rag.prompt.knowledgeIds).toEqual([]);
    expect(direct.structured.facts.some((fact) => fact.kind === 'hunk')).toBe(true);
    expect(rag.structured.facts).toEqual(direct.structured.facts);
    expect(rag.prompt.system).toBe(direct.prompt.system);
    expect(rag.prompt.user).toBe(direct.prompt.user);
  });

  it('uses one capture across providers and pipelines without constructing providers in dry-run', async () => {
    const capture = vi.fn(options.capture);
    const provider = vi.fn(() => { throw new Error('must not create provider'); });
    const { report } = await runExperiment({ ...options, config: config(), live: false, capture, provider });
    expect(capture).toHaveBeenCalledTimes(1);
    expect(provider).not.toHaveBeenCalled();
    expect(report.status).toBe('dry-run');
    expect(report.projection.requests).toBe(0);
    expect(report.cases).toHaveLength(4);
    expect(new Set(report.cases.map((entry) => entry.evidenceHash)).size).toBe(1);
    expect(new Set(report.cases.map((entry) => entry.schemaSha256)).size).toBe(2);
  });

  it('blocks the entire matrix before requests for unknown pricing, missing cap confirmation, and aggregate limits', async () => {
    const provider = vi.fn(() => { throw new Error('must not create provider'); });
    for (const overrides of [
      { config: config(), capsConfirmed: false },
      { config: config({ providers: [{ provider: 'openai', model: 'unknown' }] }) },
      { config: config({ maxRequests: 3 }) },
      { config: config({ budgetUsd: 0.01 }) },
      { config: config({ externalCapsUsd: { openai: 0.3, anthropic: 0.3 } }) },
      { config: config(), credentialReady: () => false },
    ]) {
      const { report } = await runExperiment({ ...options, ...overrides, provider });
      expect(report.status).toBe('blocked');
      expect(report.projection.requests).toBe(0);
    }
    expect(provider).not.toHaveBeenCalled();
  });

  it('records an output-cap truncation separately from schema or factual rejection', async () => {
    const { report } = await runExperiment({
      ...options, config: config({ providers: [targets[0]], pipelines: ['v3'] }),
      provider: (target) => ({
        id: target.provider, model: target.model, local: false,
        complete: async () => usage({ raw: '{"claims":', stopReason: 'max_output_tokens' }),
      }),
    });
    expect(report.status).toBe('completed');
    expect(report.cases[0].outcome).toMatchObject({ status: 'error', category: 'truncated', jsonParsed: false, validation: null });
  });

  it('refuses paid campaign dispatch when only the legacy cap flag is supplied', async () => {
    const provider = vi.fn(() => { throw new Error('must not construct a provider'); });
    const { report } = await runExperiment({
      ...options, provider,
      config: config({ budgetUsd: 5, campaignId: 'mock-campaign' }),
    });
    expect(report.status).toBe('blocked');
    expect(report.stopReason).toMatch(/independently verified, credential-bound hard caps/);
    expect(report.projection.requests).toBe(0);
    expect(provider).not.toHaveBeenCalled();
  });

  it('records schema errors, unauthorized references, and valid structured responses without identifying providers in the review export', async () => {
    const active = config();
    const { report, review } = await runExperiment({
      ...options, config: active,
      provider: (target) => ({
        id: target.provider, model: target.model, local: false,
        async complete(prompt) {
          const raw = prompt.system.includes('supplied fact records') ? (() => {
            const src = JSON.parse(prompt.user) as { facts: Array<{ id: string; kind: string }> };
            const factIds = [target.provider === 'anthropic' ? 'F' + '0'.repeat(24) : src.facts.find((fact) => fact.kind === 'assignment')!.id];
            return JSON.stringify({
              schemaVersion: STRUCTURED_PIPELINE_VERSION, interpretation: { kind: 'competing-values', factIds },
              risks: [{ kind: 'runtime-behavior', certainty: 'possible', factIds }],
              uncertainties: [{ kind: 'intended-values', factIds }], humanDecisionNeeded: { kind: 'choose-values', factIds },
            });
          })() : '{}';
          return usage({ provider: target.provider, model: target.model, actualModel: target.model, raw });
        },
      }),
    });
    expect(report.status).toBe('completed');
    expect(report.projection.requests).toBe(4);
    expect(report.cases.filter((entry) => entry.outcome?.status === 'accepted')).toHaveLength(1);
    expect(report.cases.filter((entry) => entry.outcome?.missingFields?.includes('$.claims'))).toHaveLength(2);
    expect(report.cases.some((entry) => JSON.stringify(entry.outcome?.validation).includes('outside the authorized'))).toBe(true);
    expect(review.cases).toHaveLength(4);
    for (const row of review.cases) {
      expect(row).not.toHaveProperty('provider');
      expect(row).not.toHaveProperty('pipeline');
      expect(row.assessment.independentVerdict).toBeNull();
    }
    const structured = report.cases.filter((entry) => entry.pipeline === 'structured-facts-v1');
    for (const entry of structured) {
      const text = review.cases.find((row) => row.id === entry.id)?.explanation;
      expect(text).toBe(entry.outcome?.validation?.renderedExplanation);
      expect(text).toMatch(/Verified facts[\s\S]*hunk[\s\S]*Developer decision/);
      expect(text).not.toContain(STRUCTURED_PIPELINE_VERSION);
      if (entry.outcome?.status === 'accepted') {
        expect(text).toMatch(/Interpretation[\s\S]*Inferred risks\nPossible: [\s\S]*Uncertainties[\s\S]*Developer decision/);
        expect(text).toMatch(/Developer decision\n.*deploy\.env \([^)]*\) \[E\d+\]/);
      }
      else expect(text).toContain('No validated model interpretation is available.');
    }
  });

  it.each(['failed', 'missing usage', 'mismatched model'] as const)('stops without retry or refund on %s', async (failure) => {
    const complete = vi.fn(async () => {
      if (failure === 'failed') throw new Error('HTTP 429');
      return failure === 'missing usage' ? usage({ promptTokens: null }) : usage({ actualModel: 'other-model' });
    });
    const { report } = await runExperiment({
      ...options, config: config(), provider: (target) => ({ id: target.provider, model: target.model, local: false, complete }),
    });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(report.status).toBe('stopped');
    expect(report.projection.reservedUsd).toBeGreaterThan(0);
    expect(report.cases.slice(1).every((entry) => entry.outcome === null)).toBe(true);
  });
});
