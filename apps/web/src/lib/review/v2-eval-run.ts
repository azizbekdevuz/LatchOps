import { mergeCalls, type ScenarioBatchEntry } from './batch-eval';
import type { ModeCallRecord } from './compare-modes';
import { isTokenRateLimit, retryDelayFromRateLimit, V2_RATE_LIMIT } from './rate-limit';

export interface V2RunLimits {
  fallbackMs: number;
  maxWaitMs: number;
  minPaceMs: number;
  maxRecoveriesPerPair: number;
  maxTotalWaitMs: number;
  maxRunMs: number;
}

const MODES = ['direct', 'rag'] as const;

function callsFor(entry: ScenarioBatchEntry, mode: (typeof MODES)[number]): ModeCallRecord[] {
  const fromAttempts = entry.attempts.flatMap((attempt) => attempt.calls.filter((call) => call.mode === mode));
  if (fromAttempts.length > 0) return fromAttempts;
  return entry.calls.filter((call) => call.mode === mode);
}

function nextPair(entries: readonly ScenarioBatchEntry[], limits: V2RunLimits): { id: string; mode: (typeof MODES)[number]; kind: 'first' | 'rate-limit-retry' } | null {
  for (const entry of entries) {
    if (entry.disposition !== 'evaluable') continue;
    for (const mode of MODES) {
      if (callsFor(entry, mode).length === 0) return { id: entry.id, mode, kind: 'first' };
    }
  }
  for (const entry of entries) {
    if (entry.disposition !== 'evaluable') continue;
    for (const mode of MODES) {
      const history = callsFor(entry, mode);
      const latest = entry.calls.find((call) => call.mode === mode) ?? history[history.length - 1];
      if (!latest || !isTokenRateLimit(latest.error)) continue;
      if (history.length >= 1 + limits.maxRecoveriesPerPair) continue;
      return { id: entry.id, mode, kind: 'rate-limit-retry' };
    }
  }
  return null;
}

export type V2StopReason = 'first-attempts-complete' | 'recoveries-complete' | 'recovery-exhausted' | 'time-budget';

export interface V2RunResult {
  stopped: V2StopReason;
  /** Every evaluable scenario/mode pair has at least one recorded attempt. */
  firstAttemptsComplete: boolean;
  /** Set when a rate-limit deadline is still in the future. */
  resumeAt: string | null;
  waitedMs: number;
}

function firstAttemptsComplete(entries: readonly ScenarioBatchEntry[]): boolean {
  for (const entry of entries) {
    if (entry.disposition !== 'evaluable') continue;
    for (const mode of MODES) {
      if (callsFor(entry, mode).length === 0) return false;
    }
  }
  return true;
}

function classifyIdle(entries: readonly ScenarioBatchEntry[], limits: V2RunLimits): V2StopReason {
  let exhausted = false;
  let recovered = false;
  for (const entry of entries) {
    if (entry.disposition !== 'evaluable') continue;
    for (const mode of MODES) {
      const history = callsFor(entry, mode);
      const latest = entry.calls.find((call) => call.mode === mode) ?? history[history.length - 1];
      if (latest && isTokenRateLimit(latest.error) && history.length >= 1 + limits.maxRecoveriesPerPair) exhausted = true;
      if (history.length > 1 && isTokenRateLimit(history[0]?.error) && latest && !isTokenRateLimit(latest.error)) recovered = true;
    }
  }
  if (exhausted) return 'recovery-exhausted';
  if (recovered) return 'recoveries-complete';
  return 'first-attempts-complete';
}

export function describeV2Run(result: Pick<V2RunResult, 'stopped' | 'firstAttemptsComplete'>): string {
  const coverage = result.firstAttemptsComplete
    ? 'First-pass coverage is complete. A 429 recovery is a later attempt, not a new first attempt.'
    : 'First-pass coverage is not complete.';
  if (result.stopped === 'first-attempts-complete') return `All planned scenario/mode pairs have a recorded first attempt. No 429 recovery is pending. ${coverage}`;
  if (result.stopped === 'recoveries-complete') return `Every eligible 429 recovery succeeded. Those successes are excluded from the first-pass score. ${coverage}`;
  if (result.stopped === 'recovery-exhausted') return `A 429 reached its recovery limit. This is not full operational completion. ${coverage}`;
  return `The run stopped because the time or wait budget was reached. The saved rate-limit deadline is unchanged. ${coverage}`;
}

/**
 * One request at a time. Untouched pairs come first. A 429 is saved, the run
 * waits, and only then may that pair be requested again as a separate attempt.
 */
export async function runV2RateLimitedBatch(input: {
  entries: ScenarioBatchEntry[];
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  runMode: (id: string, mode: 'direct' | 'rag') => Promise<ModeCallRecord>;
  persist: (entries: ScenarioBatchEntry[], pause: { resumeAt: string } | null) => void;
  resumeAt?: string | null;
  limits?: Partial<V2RunLimits>;
}): Promise<V2RunResult> {
  const limits = { ...V2_RATE_LIMIT, ...input.limits };
  const started = input.now();
  let waited = 0;
  let requests = 0;
  const finish = (stopped: V2StopReason, resumeAt: string | null): V2RunResult => ({
    stopped,
    firstAttemptsComplete: firstAttemptsComplete(input.entries),
    resumeAt,
    waitedMs: waited,
  });
  /** Sleep toward an existing deadline without moving or clearing it early. */
  const waitUntil = async (deadlineMs: number, resumeAt: string): Promise<'ready' | 'budget'> => {
    while (input.now() < deadlineMs) {
      const remaining = deadlineMs - input.now();
      const chunk = Math.min(remaining, limits.maxWaitMs, limits.maxTotalWaitMs - waited, limits.maxRunMs - (input.now() - started));
      if (chunk <= 0) {
        input.persist(input.entries, { resumeAt });
        return 'budget';
      }
      input.persist(input.entries, { resumeAt });
      await input.sleep(chunk);
      waited += chunk;
    }
    input.persist(input.entries, null);
    return 'ready';
  };
  if (input.resumeAt) {
    const deadline = Date.parse(input.resumeAt);
    if (Number.isNaN(deadline)) return finish('time-budget', input.resumeAt);
    if (deadline > input.now()) {
      const ready = await waitUntil(deadline, input.resumeAt);
      if (ready === 'budget') return finish('time-budget', input.resumeAt);
    } else {
      input.persist(input.entries, null);
    }
  }
  while (input.now() - started < limits.maxRunMs) {
    const pair = nextPair(input.entries, limits);
    if (!pair) return finish(classifyIdle(input.entries, limits), null);
    if (requests > 0 && limits.minPaceMs > 0) {
      const paceDeadline = input.now() + limits.minPaceMs;
      const ready = await waitUntil(paceDeadline, new Date(paceDeadline).toISOString());
      if (ready === 'budget') return finish('time-budget', new Date(paceDeadline).toISOString());
    }
    const call = await input.runMode(pair.id, pair.mode);
    requests += 1;
    const entry = input.entries.find((item) => item.id === pair.id);
    if (!entry) continue;
    entry.attempts.push({ attemptedAt: new Date(input.now()).toISOString(), calls: [call] });
    entry.calls = mergeCalls(entry.calls, [call]);
    input.persist(input.entries, null);
    if (!isTokenRateLimit(call.error)) continue;
    if (nextPair(input.entries, limits) === null) return finish(classifyIdle(input.entries, limits), null);
    const delay = retryDelayFromRateLimit({ message: call.error }, limits);
    const deadlineMs = input.now() + delay;
    const resumeAt = new Date(deadlineMs).toISOString();
    if (delay <= 0) continue;
    const ready = await waitUntil(deadlineMs, resumeAt);
    if (ready === 'budget') return finish('time-budget', resumeAt);
  }
  return finish('time-budget', input.resumeAt ?? null);
}
