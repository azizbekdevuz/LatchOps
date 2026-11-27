import { describe, expect, it } from 'vitest';
import { buildReport, emptyBatch, type ScenarioBatchEntry } from './batch-eval';
import type { ModeCallRecord } from './compare-modes';
import { GROQ_GENERATION } from './groq';
import { boundedWaitMs, parseRetryDurationMs, retryDelayFromRateLimit } from './rate-limit';
import { describeV2Run, runV2RateLimitedBatch } from './v2-eval-run';

function call(mode: 'direct' | 'rag', status: 'accepted' | 'rejected' | 'error', error: string | null): ModeCallRecord {
  const accepted = status === 'accepted';
  return {
    mode,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    countsAsModelEvaluation: accepted,
    schemaVersion: 1,
    pipelineVersion: 2,
    schemaValid: status !== 'error',
    settings: { ...GROQ_GENERATION },
    evidenceIds: ['E1'],
    factEvidenceIds: ['E1'],
    leakedFactIds: [],
    promptChars: 10,
    rawOutput: accepted ? '{"schemaVersion":1}' : null,
    resolvedOutput: null,
    validatedOutput: null,
    validationStatus: status,
    rejectionReasons: [],
    claimChecks: [],
    unsupportedKeyClaims: 0,
    keyClaims: accepted ? 1 : 0,
    latencyMs: accepted ? 10 : null,
    promptTokens: accepted ? 5 : null,
    outputTokens: accepted ? 2 : null,
    error,
  };
}

function entry(id: string, priors: ModeCallRecord[] = []): ScenarioBatchEntry {
  const base = emptyBatch().find((item) => item.id === id)!;
  if (priors.length === 0) return base;
  return {
    ...base,
    calls: priors,
    attempts: priors.map((prior) => ({ attemptedAt: 'saved', calls: [prior] })),
  };
}

function harness(entries: ScenarioBatchEntry[], replies: ModeCallRecord[], options: { resumeAt?: string; now?: number } = {}) {
  let now = options.now ?? 1_000_000;
  const sleeps: number[] = [];
  const ran: string[] = [];
  const pauses: Array<string | null> = [];
  let cursor = 0;
  const result = runV2RateLimitedBatch({
    entries,
    resumeAt: options.resumeAt,
    now: () => now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
    persist: (_entries, pause) => {
      pauses.push(pause?.resumeAt ?? null);
    },
    runMode: async (id, mode) => {
      ran.push(`${id}:${mode}`);
      const next = replies[cursor];
      cursor += 1;
      if (!next) throw new Error('no mock reply');
      return { ...next, mode };
    },
    limits: { minPaceMs: 0, fallbackMs: 1_000, maxWaitMs: 5_000, maxRecoveriesPerPair: 2, maxTotalWaitMs: 20_000, maxRunMs: 60_000 },
  });
  return { result, sleeps, ran, pauses, entries };
}

describe('v2 rate-limit pacing', () => {
  it('parses retry durations and caps a missing or daily value', () => {
    expect(parseRetryDurationMs('2.5')).toBe(2500);
    expect(parseRetryDurationMs('try again in 2.5s')).toBe(2500);
    expect(parseRetryDurationMs('7s')).toBe(7000);
    expect(parseRetryDurationMs('soon')).toBeNull();
    expect(boundedWaitMs(null)).toBe(60_000);
    expect(retryDelayFromRateLimit({ retryAfter: '86400' })).toBe(90_000);
    expect(retryDelayFromRateLimit({ resetTokens: '1500ms', retryAfter: 'soon' })).toBe(1500);
  });

  it('records a 429 and lets the later success stay out of the first attempt', async () => {
    const entries = [entry('S11', [call('rag', 'accepted', null)])];
    const run = harness(entries, [call('direct', 'error', 'Groq HTTP 429 code=rate_limit_exceeded retry_after_ms=1000'), call('direct', 'accepted', null)]);
    const done = await run.result;
    expect(done.stopped).toBe('recoveries-complete');
    expect(done.firstAttemptsComplete).toBe(true);
    expect(describeV2Run(done)).toMatch(/excluded from the first-pass score/);
    expect(run.ran).toEqual(['S11:direct', 'S11:direct']);
    expect(run.sleeps).toEqual([1000]);
    expect(entries[0]?.attempts).toHaveLength(3);
    const report = buildReport({ entries, generatedAt: '2026-11-26T00:00:00.000Z', model: 'openai/gpt-oss-20b', seededFrom: null, rateLimitStop: false });
    expect(report.firstPass.accepted).toBe(1);
    expect(report.firstPass.providerFailures).toBe(1);
    expect(report.metrics.accepted).toBe(2);
    expect(report.firstPass.attempted).toBe(2);
    expect(report.metrics.attempted).toBe(2);
  });

  it('stops after the recovery cap when every retry is still rate limited', async () => {
    const entries = [entry('S11', [call('rag', 'accepted', null)])];
    const rate = call('direct', 'error', 'Groq HTTP 429 code=rate_limit_exceeded');
    const run = harness(entries, [rate, rate, rate, rate]);
    const done = await run.result;
    expect(done.stopped).toBe('recovery-exhausted');
    expect(done.firstAttemptsComplete).toBe(true);
    expect(describeV2Run(done)).toMatch(/not full operational completion/);
    expect(describeV2Run(done)).toMatch(/not a new first attempt/);
    expect(run.ran).toHaveLength(3);
    expect(entries[0]?.attempts).toHaveLength(4);
    expect(run.pauses.some((pause) => pause !== null)).toBe(true);
  });

  it('finishes an interrupted wait and does not repeat a saved non-rate-limit failure', async () => {
    const failed = call('direct', 'rejected', null);
    const entries = [entry('S03', [failed, call('rag', 'accepted', null)]), entry('S11', [call('rag', 'accepted', null)])];
    const run = harness(entries, [call('direct', 'accepted', null)], { resumeAt: new Date(1_000_000 + 4_000).toISOString(), now: 1_000_000 });
    const done = await run.result;
    expect(done.stopped).toBe('first-attempts-complete');
    expect(run.sleeps[0]).toBe(4_000);
    expect(run.ran).toEqual(['S11:direct']);
    expect(entries[0]?.attempts).toHaveLength(2);
  });

  it('waits out a saved deadline longer than 90 seconds without moving it', async () => {
    const entries = [entry('S11', [call('rag', 'accepted', null)])];
    const deadline = new Date(1_000_000 + 200_000).toISOString();
    let now = 1_000_000;
    const sleeps: number[] = [];
    const pauses: Array<string | null> = [];
    const done = await runV2RateLimitedBatch({
      entries,
      resumeAt: deadline,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
      persist: (_entries, pause) => {
        pauses.push(pause?.resumeAt ?? null);
      },
      runMode: async () => call('direct', 'accepted', null),
      limits: { minPaceMs: 0, fallbackMs: 60_000, maxWaitMs: 90_000, maxRecoveriesPerPair: 2, maxTotalWaitMs: 400_000, maxRunMs: 400_000 },
    });
    expect(sleeps).toEqual([90_000, 90_000, 20_000]);
    expect(pauses.filter((pause) => pause !== null).every((pause) => pause === deadline)).toBe(true);
    expect(pauses.at(-1)).toBeNull();
    expect(done.stopped).toBe('first-attempts-complete');
    expect(done.resumeAt).toBeNull();
  });

  it('stops on the wait budget and keeps the original deadline', async () => {
    const entries = [entry('S11')];
    const deadline = new Date(1_000_000 + 200_000).toISOString();
    let now = 1_000_000;
    const pauses: Array<string | null> = [];
    const done = await runV2RateLimitedBatch({
      entries,
      resumeAt: deadline,
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      persist: (_entries, pause) => {
        pauses.push(pause?.resumeAt ?? null);
      },
      runMode: async () => call('direct', 'accepted', null),
      limits: { minPaceMs: 0, fallbackMs: 60_000, maxWaitMs: 90_000, maxRecoveriesPerPair: 2, maxTotalWaitMs: 100_000, maxRunMs: 400_000 },
    });
    expect(done.stopped).toBe('time-budget');
    expect(done.firstAttemptsComplete).toBe(false);
    expect(done.resumeAt).toBe(deadline);
    expect(pauses.at(-1)).toBe(deadline);
    expect(describeV2Run(done)).toMatch(/deadline is unchanged/);
  });
});
