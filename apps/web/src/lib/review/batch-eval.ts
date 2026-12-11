import type { ModeCallRecord } from './compare-modes';
import { GROQ_GENERATION } from './groq';
import { REVIEW_SCENARIOS, type ReviewScenario } from './scenarios';

export const BATCH_SCHEMA_VERSION = 1;
export const ACCEPTED_TARGET = 0.8;
export const UNSUPPORTED_KEY_TARGET = 0.1;
const PROVIDER_NAMES = { groq: 'Groq', openrouter: 'OpenRouter', ollama: 'Ollama' };

export type ScenarioDisposition = 'evaluable' | 'deterministic_control' | 'duplicate_evidence';

export interface ScenarioPlan {
  id: string;
  title: string;
  disposition: ScenarioDisposition;
  reason: string;
  sameEvidenceAs: string | null;
}

export interface ScenarioAttempt {
  attemptedAt: string;
  calls: ModeCallRecord[];
}

export interface ScenarioBatchEntry extends ScenarioPlan {
  calls: ModeCallRecord[];
  attempts: ScenarioAttempt[];
  captureError: string | null;
}

export interface BatchReport {
  schemaVersion: 1;
  generatedAt: string;
  provider: 'groq' | 'openrouter' | 'ollama';
  model: string | null;
  settings: typeof GROQ_GENERATION;
  seededFrom: string | null;
  rateLimitStop: boolean;
  /** Retries of failed calls run only when this is true. A normal resume leaves it false. */
  retryEnabled: boolean;
  scheduling: {
    unattemptedCalls: number;
    retryEligibleCalls: number;
  };
  scenarios: ScenarioBatchEntry[];
  coverage: {
    scenarios: number;
    evaluable: number;
    deterministicControls: number;
    duplicateEvidence: number;
    plannedCalls: number;
    attemptedCalls: number;
    complete: boolean;
  };
  metrics: {
    accepted: number;
    attempted: number;
    acceptanceRate: number | null;
    unsupportedKeyClaims: number;
    keyClaimsOnValidOutput: number;
    unsupportedKeyRate: number | null;
    promptTokens: number;
    outputTokens: number;
    meanLatencyMs: number | null;
    providerFailures: number;
    schemaFailures: number;
    validationRejections: number;
    spanFormatRejections: number;
    groundingRejections: number;
    spanFormatKeyClaims: number;
    groundingKeyClaims: number;
  };
  /** Metrics of the first attempt for each mode. Later resumes do not replace these numbers. */
  firstPass: BatchReport['metrics'];
  /** Academic targets scored from firstPass. metrics remains the latest operational outcome. */
  targets: {
    acceptedAtLeast: number;
    unsupportedKeyAtMost: number;
    applicable: boolean;
    acceptedMet: boolean;
    unsupportedKeyMet: boolean;
    reason: string;
  };
}

function conflictIdentity(spec: ReviewScenario['repo']): string {
  return JSON.stringify({
    releaseBranch: spec.releaseBranch,
    base: spec.base,
    ours: spec.ours,
    theirs: spec.theirs,
    messages: spec.messages,
    fillerCommits: spec.fillerCommits ?? 0,
  });
}

function controlReason(control: ReviewScenario['control']): string {
  if (control === 'no_consent') return 'The scenario withholds consent, so no model call is made.';
  if (control === 'bad_llm') return 'The scenario checks fixed malformed outputs. A live model call is not this test.';
  return 'This scenario checks approval, role, or lifecycle behavior. It is not a separate explanation fixture.';
}

/** Classify every scenario. Duplicate conflict snapshots and control tests are not extra model cases. */
export function planExplanationScenarios(scenarios: readonly ReviewScenario[] = REVIEW_SCENARIOS): ScenarioPlan[] {
  const seen = new Map<string, string>();
  return scenarios.map((scenario) => {
    const identity = conflictIdentity(scenario.repo);
    const prior = seen.get(identity) ?? null;
    if (!prior) seen.set(identity, scenario.id);
    if (scenario.category === 'control' || scenario.control) {
      return {
        id: scenario.id,
        title: scenario.title,
        disposition: 'deterministic_control',
        reason: controlReason(scenario.control),
        sameEvidenceAs: prior,
      };
    }
    if (prior) {
      return {
        id: scenario.id,
        title: scenario.title,
        disposition: 'duplicate_evidence',
        reason: `The captured conflict matches ${prior}. The explanation prompt does not include the later human resolution or the selected recovery.`,
        sameEvidenceAs: prior,
      };
    }
    const partial = scenario.expected.evidenceTruncated ? ' Capture keeps only part of a large conflict.' : '';
    return {
      id: scenario.id,
      title: scenario.title,
      disposition: 'evaluable',
      reason: `This scenario has its own conflict fixture.${partial}`,
      sameEvidenceAs: null,
    };
  });
}

export function emptyBatch(scenarios: readonly ReviewScenario[] = REVIEW_SCENARIOS): ScenarioBatchEntry[] {
  return planExplanationScenarios(scenarios).map((plan) => ({ ...plan, calls: [], attempts: [], captureError: null }));
}

/** A saved hosted-model call succeeds only when its validated explanation meets the evaluation requirements. */
export function callSucceeded(call: ModeCallRecord | undefined, provider?: BatchReport['provider']): boolean {
  if (!call) return false;
  const settings = call.settings;
  return (call.provider === 'groq' || call.provider === 'openrouter')
    && (provider === undefined || call.provider === provider)
    && (call.provider !== 'openrouter' || call.schemaValid === true)
    && call.countsAsModelEvaluation
    && call.validationStatus === 'accepted'
    && call.error === null
    && typeof call.rawOutput === 'string'
    && call.rawOutput.length > 0
    && settings.temperature === GROQ_GENERATION.temperature
    && settings.seed === GROQ_GENERATION.seed
    && settings.maxOutputTokens === GROQ_GENERATION.maxOutputTokens
    && settings.reasoningEffort === GROQ_GENERATION.reasoningEffort
    && settings.includeReasoning === GROQ_GENERATION.includeReasoning;
}

export function pendingModes(calls: ModeCallRecord[] | undefined): Array<'direct' | 'rag'> {
  return (['direct', 'rag'] as const).filter((mode) => !callSucceeded(calls?.find((call) => call.mode === mode)));
}

const EXPLANATION_MODES = ['direct', 'rag'] as const;

function latestRecordedCalls(entry: ScenarioBatchEntry): Map<(typeof EXPLANATION_MODES)[number], ModeCallRecord> {
  const latest = new Map<(typeof EXPLANATION_MODES)[number], ModeCallRecord>();
  for (const attempt of entry.attempts) {
    for (const call of attempt.calls) latest.set(call.mode, call);
  }
  for (const call of entry.calls) latest.set(call.mode, call);
  return latest;
}

export interface ScheduledCalls {
  id: string;
  modes: Array<(typeof EXPLANATION_MODES)[number]>;
}

/**
 * Phase A walks every evaluable scenario and keeps only modes with no saved call.
 * Phase B retries a failed or rejected mode only when `retry` is true.
 * An accepted call is never scheduled again.
 */
export function scheduleExplanationCalls(entries: readonly ScenarioBatchEntry[], options: { retry?: boolean } = {}): ScheduledCalls[] {
  const evaluable = entries.filter((entry) => entry.disposition === 'evaluable');
  const unattempted = evaluable.flatMap((entry) => {
    const recorded = latestRecordedCalls(entry);
    const modes = EXPLANATION_MODES.filter((mode) => !recorded.has(mode));
    return modes.length > 0 ? [{ id: entry.id, modes }] : [];
  });
  if (!options.retry) return unattempted;
  const retries = evaluable.flatMap((entry) => {
    const recorded = latestRecordedCalls(entry);
    const modes = EXPLANATION_MODES.filter((mode) => recorded.has(mode) && !callSucceeded(recorded.get(mode)));
    return modes.length > 0 ? [{ id: entry.id, modes }] : [];
  });
  return [...unattempted, ...retries];
}

function schedulingCounts(entries: readonly ScenarioBatchEntry[]): BatchReport['scheduling'] {
  const count = (steps: ScheduledCalls[]) => steps.reduce((sum, step) => sum + step.modes.length, 0);
  const unattemptedCalls = count(scheduleExplanationCalls(entries));
  return {
    unattemptedCalls,
    retryEligibleCalls: count(scheduleExplanationCalls(entries, { retry: true })) - unattemptedCalls,
  };
}

/** Keep a successful mode. Replace a failed mode. Append nothing over a success. */
export function mergeCalls(previous: ModeCallRecord[], incoming: ModeCallRecord[]): ModeCallRecord[] {
  const next = [...previous];
  for (const call of incoming) {
    const index = next.findIndex((item) => item.mode === call.mode);
    if (index >= 0 && callSucceeded(next[index])) continue;
    if (index >= 0) next[index] = call;
    else next.push(call);
  }
  return (['direct', 'rag'] as const).flatMap((mode) => {
    const call = next.find((item) => item.mode === mode);
    return call ? [call] : [];
  });
}

export function reconcileBatch(saved: ScenarioBatchEntry[] | undefined, scenarios: readonly ReviewScenario[] = REVIEW_SCENARIOS): ScenarioBatchEntry[] {
  const fresh = emptyBatch(scenarios);
  return fresh.map((entry) => {
    const previous = saved?.find((item) => item.id === entry.id);
    if (!previous) return entry;
    return {
      ...entry,
      calls: previous.calls ?? [],
      attempts: previous.attempts ?? [],
      captureError: previous.captureError ?? null,
    };
  });
}

function rate(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

const SPAN_FORMAT_REASON = 'span is not exactly the cited evidence source:';

function isSchemaFailure(call: ModeCallRecord): boolean {
  return call.validationStatus === 'error' && /json_validate_failed|missing_properties=|invalid_fields=|schema_gap=/.test(call.error ?? '');
}

function isSpanFormatReason(reason: string): boolean {
  return reason.startsWith(SPAN_FORMAT_REASON);
}

function keyIds(call: ModeCallRecord): Set<string> {
  const output = call.validatedOutput;
  if (!output || typeof output !== 'object' || !Array.isArray((output as { claims?: unknown }).claims)) return new Set();
  return new Set(
    (output as { claims: Array<{ id?: string; key?: boolean }> }).claims
      .filter((claim) => claim.key === true && typeof claim.id === 'string')
      .map((claim) => claim.id as string),
  );
}

/** Span-format means every reason is an exact-span mismatch. An unknown id is grounding. */
function keyClaimSplit(call: ModeCallRecord): { spanFormat: number; grounding: number } {
  const keys = keyIds(call);
  let spanFormat = 0;
  let grounding = 0;
  for (const check of call.claimChecks) {
    if (check.support === 'supported' || !keys.has(check.id)) continue;
    if (check.reasons.length > 0 && check.reasons.every(isSpanFormatReason)) spanFormat += 1;
    else grounding += 1;
  }
  return { spanFormat, grounding };
}

function rejectionKind(call: ModeCallRecord): 'span-format' | 'grounding' | null {
  if (call.validationStatus !== 'rejected') return null;
  const unsupported = call.claimChecks.filter((check) => check.support !== 'supported');
  if (unsupported.length === 0) return 'grounding';
  const formatOnly = unsupported.every((check) => check.reasons.length > 0 && check.reasons.every(isSpanFormatReason));
  return formatOnly ? 'span-format' : 'grounding';
}

function firstPassCalls(entries: ScenarioBatchEntry[]): ModeCallRecord[] {
  const calls: ModeCallRecord[] = [];
  for (const entry of entries) {
    if (entry.disposition !== 'evaluable') continue;
    const earliest = new Map<'direct' | 'rag', ModeCallRecord>();
    // Legacy checkpoints may have a saved call without attempt history for that mode.
    const history = [...entry.attempts.flatMap((attempt) => attempt.calls), ...entry.calls];
    for (const call of history) {
      if (!earliest.has(call.mode)) earliest.set(call.mode, call);
    }
    for (const mode of ['direct', 'rag'] as const) {
      const call = earliest.get(mode);
      if (call) calls.push(call);
    }
  }
  return calls;
}

function measure(calls: ModeCallRecord[], provider: BatchReport['provider']): BatchReport['metrics'] {
  const accepted = calls.filter((call) => callSucceeded(call, provider)).length;
  const valid = calls.filter((call) => call.validationStatus === 'accepted' || call.validationStatus === 'rejected');
  const unsupportedKeyClaims = valid.reduce((sum, call) => sum + call.unsupportedKeyClaims, 0);
  const keyClaimsOnValidOutput = valid.reduce((sum, call) => sum + call.keyClaims, 0);
  const measured = calls.filter((call) => call.error === null && call.latencyMs !== null);
  const split = calls.map(keyClaimSplit).reduce(
    (sum, item) => ({ spanFormat: sum.spanFormat + item.spanFormat, grounding: sum.grounding + item.grounding }),
    { spanFormat: 0, grounding: 0 },
  );
  const failed = calls.filter((call) => call.validationStatus === 'error' || call.error !== null);
  return {
    accepted,
    attempted: calls.length,
    acceptanceRate: rate(accepted, calls.length),
    unsupportedKeyClaims,
    keyClaimsOnValidOutput,
    unsupportedKeyRate: rate(unsupportedKeyClaims, keyClaimsOnValidOutput),
    promptTokens: calls.reduce((sum, call) => sum + (call.promptTokens ?? 0), 0),
    outputTokens: calls.reduce((sum, call) => sum + (call.outputTokens ?? 0), 0),
    meanLatencyMs: measured.length === 0 ? null : Math.round(measured.reduce((sum, call) => sum + (call.latencyMs ?? 0), 0) / measured.length),
    schemaFailures: failed.filter(isSchemaFailure).length,
    providerFailures: failed.filter((call) => !isSchemaFailure(call)).length,
    validationRejections: calls.filter((call) => call.validationStatus === 'rejected').length,
    spanFormatRejections: calls.filter((call) => rejectionKind(call) === 'span-format').length,
    groundingRejections: calls.filter((call) => rejectionKind(call) === 'grounding').length,
    spanFormatKeyClaims: split.spanFormat,
    groundingKeyClaims: split.grounding,
  };
}

export function buildReport(input: {
  entries: ScenarioBatchEntry[];
  generatedAt: string;
  provider?: BatchReport['provider'];
  model: string | null;
  seededFrom: string | null;
  rateLimitStop: boolean;
  retryEnabled?: boolean;
}): BatchReport {
  const entries = input.entries;
  const evaluable = entries.filter((entry) => entry.disposition === 'evaluable');
  const provider = input.provider ?? 'groq';
  const calls = evaluable.flatMap((entry) => [...latestRecordedCalls(entry).values()]);
  const metrics = measure(calls, provider);
  const firstPass = measure(firstPassCalls(entries), provider);
  const plannedCalls = evaluable.length * 2;
  const complete = plannedCalls > 0
    && metrics.attempted === plannedCalls
    && evaluable.every((entry) => entry.captureError === null);
  const firstPassComplete = plannedCalls > 0
    && firstPass.attempted === plannedCalls
    && evaluable.every((entry) => entry.captureError === null);
  const applicable = firstPassComplete;
  let reason = 'Targets use the first attempt of each direct and RAG call. The current outcome keeps later results separately.';
  if (!firstPassComplete && input.rateLimitStop) reason = `${PROVIDER_NAMES[provider]} returned HTTP 429 before every planned first attempt. Targets are not applied to a partial run.`;
  else if (!firstPassComplete) reason = 'The first-attempt set is incomplete. Targets are not applied to a partial run.';
  else if (firstPass.keyClaimsOnValidOutput === 0) reason = 'No schema-valid first-attempt output contained a key claim.';
  const acceptedMet = applicable && firstPass.acceptanceRate !== null && firstPass.acceptanceRate >= ACCEPTED_TARGET;
  const unsupportedKeyMet = applicable && firstPass.unsupportedKeyRate !== null && firstPass.unsupportedKeyRate <= UNSUPPORTED_KEY_TARGET;
  return {
    schemaVersion: BATCH_SCHEMA_VERSION,
    generatedAt: input.generatedAt,
    provider,
    model: input.model,
    settings: { ...GROQ_GENERATION },
    seededFrom: input.seededFrom,
    rateLimitStop: input.rateLimitStop,
    retryEnabled: input.retryEnabled === true,
    scheduling: schedulingCounts(entries),
    scenarios: entries,
    coverage: {
      scenarios: entries.length,
      evaluable: evaluable.length,
      deterministicControls: entries.filter((entry) => entry.disposition === 'deterministic_control').length,
      duplicateEvidence: entries.filter((entry) => entry.disposition === 'duplicate_evidence').length,
      plannedCalls,
      attemptedCalls: metrics.attempted,
      complete,
    },
    metrics,
    firstPass,
    targets: {
      acceptedAtLeast: ACCEPTED_TARGET,
      unsupportedKeyAtMost: UNSUPPORTED_KEY_TARGET,
      applicable,
      acceptedMet,
      unsupportedKeyMet,
      reason,
    },
  };
}

function percent(value: number | null): string {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

/** Markdown avoids `token=` so the secret redactor does not hide token counts. */
export function renderBatchMarkdown(report: BatchReport): string {
  const lines = [
    '# Explanation batch (generated)',
    '',
    `Generated: ${report.generatedAt}. Provider: ${report.provider}. Model: ${report.model ?? 'not called'}.`,
    `Settings for every mode: temperature ${report.settings.temperature}, seed ${report.settings.seed}, max output tokens ${report.settings.maxOutputTokens}, reasoning effort ${report.settings.reasoningEffort}, include reasoning ${report.settings.includeReasoning}.`,
    report.seededFrom ? `Preserved calls were loaded from ${report.seededFrom}.` : 'No earlier call was seeded.',
    '',
    '## Coverage',
    '',
    `${report.coverage.scenarios} scenarios were inspected. ${report.coverage.evaluable} have their own conflict evidence and are sent to the model. ${report.coverage.deterministicControls} are deterministic control tests. ${report.coverage.duplicateEvidence} repeat a conflict that is already in the explanation set.`,
    `Planned model calls: ${report.coverage.plannedCalls}. Attempted: ${report.coverage.attemptedCalls}. Complete: ${report.coverage.complete ? 'yes' : 'no'}.`,
    `Scheduling: retries ${report.retryEnabled ? 'enabled' : 'disabled'}. Unattempted calls: ${report.scheduling.unattemptedCalls}. Failed or rejected calls left for an explicit retry: ${report.scheduling.retryEligibleCalls}.`,
    ...(report.rateLimitStop ? [`The batch stopped after ${PROVIDER_NAMES[report.provider]} HTTP 429. Saved attempts were kept. That rate-limited call is not sent again unless retries are enabled.`] : []),
    '',
    '## Current outcome',
    '',
    'These numbers use the latest saved call for each mode. A later retry can replace a failure here. They are operational results and are not the target score.',
    '',
    `Accepted explanations: ${report.metrics.accepted}/${report.metrics.attempted} (${percent(report.metrics.acceptanceRate)}).`,
    `Unsupported key claims on schema-valid output: ${report.metrics.unsupportedKeyClaims}/${report.metrics.keyClaimsOnValidOutput} (${percent(report.metrics.unsupportedKeyRate)}).`,
    `Schema failures: ${report.metrics.schemaFailures}. Other provider failures: ${report.metrics.providerFailures}. Validation rejections: ${report.metrics.validationRejections}.`,
    '',
    '## Targets',
    '',
    'Targets apply to the first attempt of each scenario and mode.',
    '',
    `Accepted explanations: ${report.firstPass.accepted}/${report.firstPass.attempted} (${percent(report.firstPass.acceptanceRate)}). Target: at least ${percent(report.targets.acceptedAtLeast)}. Met: ${report.targets.acceptedMet ? 'yes' : 'no'}.`,
    `Unsupported key claims on schema-valid output: ${report.firstPass.unsupportedKeyClaims}/${report.firstPass.keyClaimsOnValidOutput} (${percent(report.firstPass.unsupportedKeyRate)}). Target: at most ${percent(report.targets.unsupportedKeyAtMost)}. Met: ${report.targets.unsupportedKeyMet ? 'yes' : 'no'}.`,
    `Of those unsupported key claims, ${report.firstPass.spanFormatKeyClaims} are span-format mismatches and ${report.firstPass.groundingKeyClaims} are other grounding failures. A span-format mismatch is an abbreviated or extended span. An unknown evidence id remains a grounding failure.`,
    report.targets.reason,
    'Schema failures and other provider failures stay in the acceptance denominator. They are excluded from the unsupported-key denominator because that rate counts schema-valid output only.',
    '',
    '## First attempt',
    '',
    `Accepted explanations: ${report.firstPass.accepted}/${report.firstPass.attempted} (${percent(report.firstPass.acceptanceRate)}).`,
    `Unsupported key claims: ${report.firstPass.unsupportedKeyClaims}/${report.firstPass.keyClaimsOnValidOutput} (${percent(report.firstPass.unsupportedKeyRate)}). Span-format key claims: ${report.firstPass.spanFormatKeyClaims}. Other grounding key claims: ${report.firstPass.groundingKeyClaims}.`,
    `Schema failures: ${report.firstPass.schemaFailures}. Other provider failures: ${report.firstPass.providerFailures}. Span-format rejections: ${report.firstPass.spanFormatRejections}. Grounding rejections: ${report.firstPass.groundingRejections}.`,
    'These numbers use only the earliest attempt of each mode. A later accepted retry stays in the current outcome and is not counted here.',
    '',
    '## Tokens and latency',
    '',
    `Latest outcome prompt tokens ${report.metrics.promptTokens}. Output tokens ${report.metrics.outputTokens}. Mean latency ms ${report.metrics.meanLatencyMs ?? 'n/a'} on calls that returned without an error.`,
    '',
    'The failure lists below use the latest saved call for each mode.',
    '',
    '## Schema failures',
    '',
  ];
  const schemaFailures = report.scenarios.flatMap((entry) => entry.calls.filter(isSchemaFailure).map((call) => `- ${entry.id} ${call.mode}: ${call.error ?? 'schema failure'}`));
  lines.push(schemaFailures.length ? schemaFailures.join('\n') : 'None.', '');
  lines.push('## Provider failures', '');
  const failures = report.scenarios.flatMap((entry) => entry.calls.filter((call) => (call.validationStatus === 'error' || call.error !== null) && !isSchemaFailure(call)).map((call) => `- ${entry.id} ${call.mode}: ${call.error ?? 'provider error'}`));
  lines.push(failures.length ? failures.join('\n') : 'None.', '');
  lines.push('## Validation rejections', '');
  const rejections = report.scenarios.flatMap((entry) => entry.calls.filter((call) => call.validationStatus === 'rejected').map((call) => {
    const kind = rejectionKind(call) ?? 'grounding';
    const reasons = call.rejectionReasons.join('; ') || 'rejected';
    return `- ${entry.id} ${call.mode} (${kind}): unsupported key claims ${call.unsupportedKeyClaims}/${call.keyClaims}; ${reasons}`;
  }));
  lines.push(rejections.length ? rejections.join('\n') : 'None.', '');
  lines.push('## Not sent to the model', '');
  const skipped = report.scenarios.filter((entry) => entry.disposition !== 'evaluable');
  lines.push(skipped.map((entry) => `- ${entry.id} (${entry.disposition}): ${entry.reason}`).join('\n'), '');
  const captures = report.scenarios.filter((entry) => entry.captureError);
  lines.push('## Fixture capture failures', '', captures.length ? captures.map((entry) => `- ${entry.id}: ${entry.captureError}`).join('\n') : 'None.', '');
  lines.push('## Calls', '');
  const callLines = report.scenarios.filter((entry) => entry.disposition === 'evaluable').flatMap((entry) => {
    if (entry.calls.length === 0) return [`- ${entry.id}: not run`];
    return entry.calls.map((call) => `- ${entry.id} ${call.mode}: ${call.validationStatus}; unsupported key claims ${call.unsupportedKeyClaims}/${call.keyClaims}; latency ms ${call.latencyMs ?? 'n/a'}; prompt tokens ${call.promptTokens ?? 'n/a'}; output tokens ${call.outputTokens ?? 'n/a'}; error ${call.error ?? 'none'}`);
  });
  lines.push(callLines.join('\n'), '');
  return lines.filter((line) => line !== undefined).join('\n');
}
