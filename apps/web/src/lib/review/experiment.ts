import { randomUUID } from 'node:crypto';
import type { RecoveryPlanV1, RepoSignalsV1 } from '@latchops/schema';
import { z } from 'zod';
import { archiveValidationContext } from './benchmark-replay';
import { hashValue, sha256 } from './canonical';
import { BenchmarkProviderError, directProvider, directWireSchema } from './direct-providers';
import { accountFor, createExperimentLedger, reserveFor, usd } from './experiment-budget';
import type { campaignLedger } from './experiment-campaign';
import { GROQ_GENERATION, groqProvider, groqResponseFormat } from './groq';
import { KNOWLEDGE_BASE } from './knowledge';
import { EXPLANATION_SAMPLING, ollamaProvider, type LlmProvider, type LlmResult } from './llm';
import { openRouterProvider } from './openrouter';
import { validatePipelineV3 } from './pipeline-v3';
import { buildPrompt, outputSchemaForPipeline, type BuiltPrompt } from './prompt';
import { detectSecrets } from './redact';
import { selectRagContext } from './retrieval';
import { evaluateRuntimeExplanation, prepareRuntimeExplanation } from './runtime-explanation';
import {
  evaluateStructuredReview, ORIGINAL_STRUCTURED_PROMPT, prepareStructuredReview, renderStructuredExplanation,
  STRUCTURED_DECISION_REVISION, STRUCTURED_EVIDENCE_REVISION, STRUCTURED_OUTPUT_JSON_SCHEMA, STRUCTURED_PROMPT_REVISION, usesRuntimeStructuredReview, type StructuredPromptRevision,
} from './structured-pipeline';
import type { EvidenceSnapshot, ExplanationMode } from './types';

const Provider = z.enum(['groq', 'openrouter', 'ollama', 'anthropic', 'openai']);
const Model = z.object({
  provider: Provider,
  model: z.string().trim().min(1).max(150),
  actualModel: z.string().trim().min(1).optional(),
  pin: z.string().regex(/^[a-zA-Z0-9._/-]+$/).optional(),
  servedBy: z.string().trim().min(1).optional(),
  prices: z.object({
    inputUsdPerMillion: z.number().finite().positive().max(1000),
    outputUsdPerMillion: z.number().finite().positive().max(1000),
    cacheReadUsdPerMillion: z.number().finite().positive().max(1000).optional(),
    source: z.string().url().refine((value) => value.startsWith('https://')),
  }).strict().optional(),
  maxOutputTokens: z.number().int().min(16).max(32768).default(2048),
  timeoutMs: z.number().int().positive().max(600000).default(120000),
  effort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
  thinkingBudget: z.number().int().positive().optional(),
  adaptiveThinking: z.boolean().optional(),
  anthropicStandardGlobal: z.boolean().optional(),
  temperature: z.number().finite().optional(),
  contextWindow: z.number().int().min(8192).max(131072).optional(),
  disablePromptCaching: z.boolean().optional(),
}).strict();
const unique = (items: readonly string[]) => new Set(items).size === items.length;
const Config = z.object({
  budgetUsd: z.number().finite().positive().max(5).default(0.5),
  campaignId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,55}$/).optional(),
  maxRequests: z.number().int().min(1).max(100).default(24),
  providers: z.array(Model).min(1).max(10),
  scenarios: z.array(z.string().regex(/^S\d{2}$/)).min(1).max(21).refine(unique).default(['S03', 'S10']),
  modes: z.array(z.enum(['direct', 'rag'])).min(1).max(2).refine(unique).default(['direct', 'rag']),
  pipelines: z.array(z.enum(['v3', 'structured-facts-v1'])).min(1).max(2).refine(unique).default(['v3', 'structured-facts-v1']),
  promptVariant: z.enum(['baseline', 'few-shot']).default('baseline'),
  structuredPromptRevision: z.enum([ORIGINAL_STRUCTURED_PROMPT, STRUCTURED_PROMPT_REVISION, STRUCTURED_EVIDENCE_REVISION, STRUCTURED_DECISION_REVISION]).default(STRUCTURED_PROMPT_REVISION),
  /** Manually verified dedicated provider-side caps, covering the entire run, never individual models. */
  externalCapsUsd: z.object({
    anthropic: z.number().positive().max(5).optional(),
    openai: z.number().positive().max(5).optional(),
    openrouter: z.number().positive().max(5).optional(),
    groq: z.number().positive().max(5).optional(),
  }).strict().default({}),
}).strict();

export type ExperimentConfig = z.infer<typeof Config>;
type Target = ExperimentConfig['providers'][number];
type Pipeline = ExperimentConfig['pipelines'][number];
export type ExperimentCapture = {
  evidence: EvidenceSnapshot;
  evidenceHash: string;
  planHash: string;
  plan: RecoveryPlanV1;
  signals: RepoSignalsV1;
};

export function parseExperimentConfig(value: unknown): ExperimentConfig {
  const config = Config.parse(value);
  if (config.budgetUsd > 0.5 && !config.campaignId) throw new Error('Budgets above $0.50 require a cumulative campaign ledger');
  if (!unique(config.providers.map((target) => target.provider + ':' + target.model))) {
    throw new Error('Use one configuration per provider and model in an experiment');
  }
  for (const target of config.providers) {
    if (target.provider !== 'anthropic' && (target.anthropicStandardGlobal || target.prices?.cacheReadUsdPerMillion !== undefined)) {
      throw new Error('Anthropic billing options require the Anthropic provider');
    }
    if (target.prices?.cacheReadUsdPerMillion !== undefined && target.prices.cacheReadUsdPerMillion > target.prices.inputUsdPerMillion) {
      throw new Error('Cache read pricing exceeds the input reservation rate');
    }
    if (target.provider === 'ollama' && target.prices) throw new Error('Local Ollama does not use hosted token pricing');
    if (target.provider !== 'ollama' && target.contextWindow) throw new Error('Context window override is only supported for Ollama');
    if (target.provider !== 'openai' && target.disablePromptCaching !== undefined) throw new Error('This cache control is only supported for OpenAI');
    if (target.provider !== 'openrouter' && (target.pin || target.servedBy)) throw new Error('Routing controls apply only to OpenRouter');
    if (target.provider !== 'openai' && target.provider !== 'anthropic') {
      if (target.temperature !== undefined || target.thinkingBudget !== undefined || target.adaptiveThinking !== undefined
        || (target.effort !== undefined && !(target.provider === 'openrouter' && ['low', 'medium', 'high'].includes(target.effort)))) {
        throw new Error('Unsupported generation controls for ' + target.provider);
      }
    }
    if (target.provider === 'openai' || target.provider === 'anthropic') {
      directProvider(target.provider, { ...target, schema: outputSchemaForPipeline(3) });
    }
  }
  return config;
}

export function prepareExperimentCase(capture: ExperimentCapture, scenario: string, mode: ExplanationMode, pipeline: Pipeline,
  variant: ExperimentConfig['promptVariant'], structuredPromptRevision: StructuredPromptRevision = STRUCTURED_PROMPT_REVISION) {
  const items = capture.evidence.items;
  const incidentId = scenario + ':' + capture.evidenceHash;
  const validationContext = { items, prompt: { contextIds: [] as string[] }, plan: capture.plan, signals: capture.signals, knowledge: KNOWLEDGE_BASE };
  if (pipeline === 'structured-facts-v1' && (structuredPromptRevision === STRUCTURED_EVIDENCE_REVISION || structuredPromptRevision === STRUCTURED_DECISION_REVISION)) {
    const runtime = prepareRuntimeExplanation(incidentId, capture.evidence, mode, structuredPromptRevision);
    validationContext.prompt.contextIds = runtime.prompt.contextIds;
    return { ...runtime, structured: runtime.context, validationContext, variant: null, structuredPromptRevision };
  }
  const legacy = pipeline === 'v3' ? buildPrompt(items, mode, { pipeline: 3, promptVariant: variant }) : null;
  const retrieval = !legacy && mode === 'rag' ? selectRagContext(items, KNOWLEDGE_BASE) : null;
  const evidenceIds = legacy?.evidenceIds ?? (retrieval?.evidence ?? items).map((item) => item.id);
  const structured = prepareStructuredReview({ incidentId, items, authorizedEvidenceIds: evidenceIds }, structuredPromptRevision);
  // Structured model responses cite incident facts only. The BM25 evidence selection is shared.
  const prompt: BuiltPrompt = legacy ?? {
    ...structured.prompt, mode, contextIds: evidenceIds, evidenceIds, knowledgeIds: [],
    retrievalQuery: retrieval?.query ?? null, factEvidenceIds: [...new Set(structured.facts.map((fact) => fact.evidenceId))],
  };
  const schema = legacy ? outputSchemaForPipeline(3) : STRUCTURED_OUTPUT_JSON_SCHEMA;
  validationContext.prompt.contextIds = prompt.contextIds;
  return { prompt, schema, structured, validationContext, variant: legacy ? variant : null, structuredPromptRevision: legacy ? null : structuredPromptRevision };
}

function wireSchema(target: Target, schema: unknown) {
  if (target.provider === 'anthropic' || target.provider === 'openai') return directWireSchema(schema);
  return target.provider === 'ollama' ? schema : groqResponseFormat(schema).json_schema.schema;
}

function generationSettings(target: Target) {
  const { provider, maxOutputTokens, timeoutMs, effort, thinkingBudget, adaptiveThinking, temperature } = target;
  const shared = { maxOutputTokens, timeoutMs };
  if (provider === 'groq') return { ...GROQ_GENERATION, ...shared, retries: 0 };
  if (provider === 'openrouter') return {
    ...shared, temperature: GROQ_GENERATION.temperature, seed: GROQ_GENERATION.seed,
    reasoningEffort: effort ?? null, pin: target.pin ?? null, allowFallbacks: false, transforms: [],
    maxPrice: target.prices ? { prompt: target.prices.inputUsdPerMillion, completion: target.prices.outputUsdPerMillion, request: 0 } : null,
  };
  if (provider === 'ollama') return { ...EXPLANATION_SAMPLING, ...shared, contextWindow: target.contextWindow ?? 32768, requireInstalled: true };
  return {
    ...shared, temperature: temperature ?? null, effort: effort ?? null, thinkingBudget: thinkingBudget ?? null, adaptiveThinking: adaptiveThinking ?? null,
    ...(target.anthropicStandardGlobal ? { serviceTier: 'standard_only', inferenceGeo: 'global', speed: 'standard' } : {}),
    ...(provider === 'openai' ? { serviceTier: 'default', truncation: 'disabled', store: false, disablePromptCaching: target.disablePromptCaching ?? false } : {}),
  };
}

export function experimentProvider(target: Target, schema: unknown, apiKey?: string): LlmProvider {
  const shared = { model: target.model, schema, timeoutMs: target.timeoutMs, maxOutputTokens: target.maxOutputTokens, consent: 'fixture' as const, apiKey };
  switch (target.provider) {
    case 'anthropic': case 'openai': return directProvider(target.provider, { ...target, ...shared });
    case 'groq': return groqProvider({ ...shared, surfaceRateLimits: true });
    case 'openrouter': return openRouterProvider({
      ...shared, pin: target.pin, budgeted: true, reasoningEffort: target.effort as 'low' | 'medium' | 'high' | undefined,
      maxPrice: target.prices ? { prompt: target.prices.inputUsdPerMillion, completion: target.prices.outputUsdPerMillion, request: 0 } : undefined,
    });
    case 'ollama': return ollamaProvider({ ...shared, requireInstalled: true, baseUrl: 'http://127.0.0.1:11434', contextWindow: target.contextWindow ?? 32768 });
  }
}

function finishCategory(result: LlmResult): string | null {
  if (!result.stopReason) return 'unverifiable_completion';
  if (/length|max_tokens|max_output_tokens|context_window|incomplete/.test(result.stopReason)) return 'truncated';
  if (!['stop', 'end_turn', 'completed'].includes(result.stopReason)) return 'provider_stop';
  return null;
}

function errorCategory(error: unknown): string {
  if (error instanceof BenchmarkProviderError) return error.category;
  const message = error instanceof Error ? error.message : '';
  if (/429|rate.limit/i.test(message)) return 'rate_limit';
  if (/401|403/i.test(message)) return 'authentication';
  if (/timeout|timed out|AbortError/i.test(message)) return 'timeout';
  if (/schema|structured output/i.test(message)) return 'unsupported_schema';
  return 'provider_error';
}

function jsonParsed(raw: string) {
  try { JSON.parse(raw); return true; } catch { return false; }
}

function missingRequired(raw: string, schema: unknown): string[] | null {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  function visit(value: unknown, rawNode: unknown, path: string): string[] {
    const node = rawNode as { required?: string[]; properties?: Record<string, unknown>; items?: unknown };
    if (Array.isArray(value) && node.items) return value.flatMap((entry, index) => visit(entry, node.items, path + '[' + index + ']'));
    if (!value || typeof value !== 'object' || !node.properties) return [];
    const object = value as Record<string, unknown>;
    return [
      ...(node.required ?? []).filter((key) => !Object.hasOwn(object, key)).map((key) => path + '.' + key),
      ...Object.entries(node.properties).flatMap(([key, child]) => Object.hasOwn(object, key) ? visit(object[key], child, path + '.' + key) : []),
    ];
  }
  return visit(parsed, schema, '$');
}

function validateCase(entry: ReturnType<typeof prepareExperimentCase>, raw: string) {
  if (!entry.variant) {
    if (usesRuntimeStructuredReview(entry.structuredPromptRevision)) {
      const result = evaluateRuntimeExplanation(raw, entry.structured);
      return { ...result, presentation: 'explanation' in result.validation ? result.validation.explanation : null, replay: null };
    }
    const validation = evaluateStructuredReview(raw, entry.structured);
    const presentation = validation.status === 'accepted' ? validation.explanation : null;
    return { validation, presentation, renderedExplanation: renderStructuredExplanation(entry.structured, validation), replay: null };
  }
  const { report, output } = validatePipelineV3(raw, entry.validationContext);
  return { validation: report, presentation: output, renderedExplanation: output ? renderV3Explanation(output) : null,
    replay: archiveValidationContext(entry.validationContext, raw) };
}

const REVIEW_FIELDS = [
  'exactAssignments', 'sideAttribution', 'authorizedEvidence', 'unsupportedClaims', 'unknownAndTruncation',
  'identifiesConflict', 'communicatesKeyDifferences', 'risksSpecificAndJustified', 'uncertaintiesExplicit',
  'decisionActionable', 'materialOmissions', 'independentVerdict', 'notes',
] as const;

type Outcome = {
  status: 'error' | 'rejected' | 'accepted' | 'inspection';
  attemptedAt: string;
  category: string | null;
  jsonParsed: boolean | null;
  missingFields: string[] | null;
  rawOutput: string | null;
  rawOutputSha256: string | null;
  metrics: Omit<LlmResult, 'raw'> | null;
  estimatedCostUsd: number | null;
  billingError: string | null;
  validation: ReturnType<typeof validateCase> | null;
};

export function renderV3Explanation(presentation: NonNullable<ReturnType<typeof validatePipelineV3>['output']>): string {
  const references = (ids: string[]) => ids.length ? ' [' + [...new Set(ids)].join(', ') + ']' : '';
  return [presentation.summary, ...presentation.claims.map((claim) => claim.text + references(claim.citations)), ...presentation.uncertainties, presentation.humanDecisionNeeded].join('\n');
}

export async function runExperiment(input: {
  config: ExperimentConfig;
  live: boolean;
  capsConfirmed: boolean;
  capture: (scenario: string) => Promise<ExperimentCapture>;
  fingerprints: Record<string, string>;
  secrets?: string[];
  credentialReady?: (provider: Exclude<Target['provider'], 'ollama'>) => boolean;
  provider?: typeof experimentProvider;
  persist?: (report: unknown) => void;
  campaign?: ReturnType<typeof campaignLedger>;
  /** Supplied only by a trusted, account-level cap verifier; the CLI flag is insufficient. */
  campaignCapsVerified?: boolean;
}) {
  const { config } = input;
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  const ledger = createExperimentLedger(config.budgetUsd, config.maxRequests);
  const captured: Record<string, ExperimentCapture> = {};
  for (const scenario of config.scenarios) {
    const capture = await input.capture(scenario);
    if (hashValue(capture.evidence) !== capture.evidenceHash) throw new Error('Evidence hash mismatch');
    captured[scenario] = capture;
  }
  const prompts = config.scenarios.flatMap((scenario) => config.modes.flatMap((mode) => config.pipelines.map((pipeline) => ({
    scenario, mode, pipeline, prepared: prepareExperimentCase(captured[scenario], scenario, mode, pipeline, config.promptVariant, config.structuredPromptRevision),
  }))));
  const cases = config.providers.flatMap((target) => prompts.map(({ scenario, mode, pipeline, prepared }) => {
      const sentSchema = wireSchema(target, prepared.schema);
      const settings = generationSettings(target);
      const inspectionOnly = usesRuntimeStructuredReview(prepared.structuredPromptRevision) && !prepared.structured.canGenerate;
      const reservation = reserveFor({ system: prepared.prompt.system, user: prepared.prompt.user, schema: sentSchema, settings, model: target.model },
        inspectionOnly ? 0 : target.maxOutputTokens, target.prices ?? null, inspectionOnly || target.provider === 'ollama');
      return {
        id: randomUUID(), scenario, pipeline, mode, target, prepared, settings, sentSchema, reservation, inspectionOnly,
        evidenceHash: captured[scenario].evidenceHash, outcome: null as Outcome | null,
      };
  }));
  const knownCases = cases.filter((entry) => entry.reservation !== null);
  const totalNanoUsd = knownCases.reduce((sum, entry) => sum + entry.reservation!.reservedNanoUsd, 0);
  const preflight: string[] = [];
  if (knownCases.length !== cases.length) preflight.push('Unknown pricing for a hosted model');
  if (cases.length > config.maxRequests) preflight.push('Matrix exceeds request limit');
  if (totalNanoUsd > ledger.projectedLimit) preflight.push('Matrix exceeds cumulative projected spending limit');
  const caps = config.externalCapsUsd;
  const hosted = [...new Set(config.providers.map((target) => target.provider))].filter((provider) => provider !== 'ollama');
  const campaignTotals = input.campaign?.totals();
  if (config.campaignId && (!campaignTotals || campaignTotals.outstanding || campaignTotals.unverifiable
      || totalNanoUsd + campaignTotals.reservedNanoUsd > ledger.projectedLimit)) {
    preflight.push('Cumulative campaign ledger is unavailable, unreconciled, or exhausted');
  }
  if (config.campaignId && hosted.length && !input.campaignCapsVerified) {
    preflight.push('Campaign requires independently verified, credential-bound hard caps; standalone inference credentials cannot verify them');
  }
  if (hosted.length && (!input.capsConfirmed || hosted.some((provider) => !caps[provider])
    || hosted.reduce((sum, provider) => sum + (caps[provider] ?? 0), 0) > config.budgetUsd)) {
    preflight.push('Dedicated provider-side hard caps must be confirmed and sum to at most the experiment budget');
  }
  for (const target of config.providers.filter((target) => target.provider === 'openrouter')) {
    if (!target.pin || !target.servedBy) preflight.push('OpenRouter requires an exact upstream pin and expected serving identity');
  }
  if (cases.some((entry) => entry.target.provider === 'ollama' && entry.reservation
    && entry.reservation.inputTokenCeiling + entry.reservation.outputTokenCeiling > (entry.target.contextWindow ?? 32768))) {
    preflight.push('Ollama prompt and output reservation exceed the configured local context window');
  }
  for (const provider of hosted) {
    if (input.live && input.credentialReady && !input.credentialReady(provider)) preflight.push(provider + ' credential is missing or invalid');
    const projection = cases.filter((entry) => entry.target.provider === provider).reduce((sum, entry) => sum + (entry.reservation?.reservedNanoUsd ?? 0), 0);
    if (caps[provider] && usd(projection + (campaignTotals?.providerReservations[provider] ?? 0)) > caps[provider]!) {
      preflight.push(provider + ' projected usage exceeds its dedicated credential cap');
    }
  }
  // A prompt may contain an unredacted credential even if it is not a known token shape.
  const hasSecret = (text: string) => detectSecrets(text).length > 0 || (input.secrets ?? []).some((secret) => secret && text.includes(secret));
  if (hasSecret(JSON.stringify({ captured, cases }))) throw new Error('Unredacted material in experiment inputs');

  const snapshot = (status: string, stopReason: string | null = null) => ({
    kind: 'latchops-architecture-experiment-v1', runId, startedAt, updatedAt: new Date().toISOString(),
    status, stopReason, dryRun: !input.live, config, fingerprints: input.fingerprints, captured, knowledge: KNOWLEDGE_BASE,
    projection: {
      estimatedWorstCaseUsd: knownCases.length === cases.length ? usd(totalNanoUsd) : null,
      cases: cases.length, preflight, ...ledger.totals,
      ...(input.campaign ? { campaign: input.campaign.totals() } : {}),
    },
    cases: cases.map(({ prepared, ...entry }) => ({
      ...entry, prompt: prepared.prompt, promptVariant: prepared.variant, structuredPromptRevision: prepared.structuredPromptRevision,
      promptSha256: hashValue(prepared.prompt),
      facts: prepared.structured.facts, authorizedFactIds: entry.pipeline === 'structured-facts-v1' ? prepared.structured.facts.map((fact) => fact.id) : [],
      outputSchema: prepared.schema, schemaSha256: hashValue(entry.sentSchema),
    })),
    groups: config.providers.flatMap((target) => config.pipelines.flatMap((pipeline) => config.modes.map((mode) => {
      const group = cases.filter((entry) => entry.target === target && entry.pipeline === pipeline && entry.mode === mode);
      const attempts = group.flatMap((entry) => entry.outcome && entry.outcome.status !== 'inspection' ? [entry.outcome] : []);
      const accepted = attempts.filter((entry) => entry.status === 'accepted').length;
      const estimatedCostUsd = attempts.length && attempts.every((entry) => entry.estimatedCostUsd !== null && !entry.billingError)
        ? attempts.reduce((sum, entry) => sum + entry.estimatedCostUsd!, 0) : null;
      const total = (field: 'promptTokens' | 'outputTokens' | 'reasoningTokens' | 'latencyMs') => attempts.length
        && attempts.every((attempt) => attempt.metrics?.[field] != null)
        ? attempts.reduce((sum, attempt) => sum + attempt.metrics![field]!, 0) : null;
      return {
        provider: target.provider, model: target.model, pipeline, mode, planned: group.length, attempted: attempts.length, accepted,
        inspectionOnly: group.filter((entry) => entry.outcome?.status === 'inspection').length,
        ...(config.structuredPromptRevision === STRUCTURED_DECISION_REVISION && pipeline === 'structured-facts-v1' ? {
          decisionUsefulnessPassed: attempts.filter((entry) => entry.validation && 'decisionUsefulness' in entry.validation
            && entry.validation.decisionUsefulness?.status === 'pass').length,
          decisionUsefulnessFailed: attempts.filter((entry) => entry.validation && 'decisionUsefulness' in entry.validation
            && entry.validation.decisionUsefulness?.status === 'fail').length,
        } : {}),
        jsonValid: attempts.filter((entry) => entry.jsonParsed === true).length,
        schemaValid: attempts.filter((entry) => entry.validation?.validation.schemaValid === true).length,
        providerFailures: attempts.filter((entry) => entry.status === 'error').length,
        rateLimits: attempts.filter((entry) => entry.category === 'rate_limit').length,
        truncated: attempts.filter((entry) => entry.category === 'truncated').length,
        promptTokens: total('promptTokens'), outputTokens: total('outputTokens'), reasoningTokens: total('reasoningTokens'),
        latencyMs: total('latencyMs'),
        estimatedCostUsd, estimatedCostPerAcceptedUsd: accepted && estimatedCostUsd !== null ? estimatedCostUsd / accepted : null,
      };
    }))),
  });
  const finish = (status: string, reason: string | null = null) => {
    const report = snapshot(status, reason);
    input.persist?.(report);
    return { report, review: {
      rubric: 'Compare against the attached redacted evidence. Record an independent verdict before unblinding. False accepts and rejects can be derived by joining case IDs. Wording may reveal which architecture produced the explanation.',
      cases: cases.flatMap((entry) => {
        if (!entry.outcome?.rawOutput && entry.outcome?.status !== 'inspection') return [];
        return [{ id: entry.id, scenario: entry.scenario, evidence: captured[entry.scenario].evidence.items,
          authorizedEvidenceIds: entry.prepared.prompt.evidenceIds, authorizedKnowledgeIds: entry.prepared.prompt.knowledgeIds,
          knowledge: KNOWLEDGE_BASE.filter((chunk) => entry.prepared.prompt.knowledgeIds.includes(chunk.id)),
          explanation: entry.outcome.validation?.renderedExplanation
            ?? (entry.pipeline === 'structured-facts-v1' ? 'No validated explanation is available.' : entry.outcome.rawOutput ?? ''),
          assessment: Object.fromEntries(REVIEW_FIELDS.map((field) => [field, null])) }];
      }).sort((a, b) => a.id.localeCompare(b.id)),
    } };
  };
  if (!input.live) return finish('dry-run');
  if (preflight.length) return finish('blocked', preflight.join('. '));
  // Construct every provider before reserving any money; capability combinations are validated locally.
  const providers = cases.map((entry) => entry.inspectionOnly ? null : (input.provider ?? experimentProvider)(entry.target, entry.prepared.schema));
  input.persist?.(snapshot('running'));
  for (const [index, entry] of cases.entries()) {
    const provider = providers[index];
    if (!provider) {
      entry.outcome = { status: 'inspection', category: 'deterministic_fallback_only', attemptedAt: new Date().toISOString(),
        jsonParsed: null, missingFields: null, rawOutput: null, rawOutputSha256: null, metrics: null,
        estimatedCostUsd: null, billingError: null, validation: validateCase(entry.prepared, '') };
      input.persist?.(snapshot('running'));
      continue;
    }
    const reservation = entry.reservation!;
    ledger.reserve(reservation);
    const attemptedAt = new Date().toISOString();
    try {
      input.campaign?.reserve({ caseId: entry.id, runId, provider: entry.target.provider, model: entry.target.model }, reservation,
        entry.target.provider === 'ollama' ? undefined : caps[entry.target.provider]);
    } catch {
      return finish('stopped', 'Campaign reservation refused; no request dispatched for this case');
    }
    input.persist?.(snapshot('running'));
    let metrics: Outcome['metrics'] = null;
    let billing: Pick<Outcome, 'estimatedCostUsd' | 'billingError'> = { estimatedCostUsd: null, billingError: null };
    try {
      const { raw, ...returned } = await provider.complete(entry.prepared.prompt);
      if (hasSecret(raw) || hasSecret(JSON.stringify(returned))) throw new BenchmarkProviderError('unredacted_response');
      metrics = returned;
      billing = accountFor({ raw, ...returned }, reservation, entry.target.prices ?? null);
      const category = finishCategory({ raw, ...returned });
      const identityMismatch = returned.provider !== entry.target.provider
        || (entry.target.provider !== 'ollama' && returned.actualModel !== (entry.target.actualModel ?? entry.target.model))
        || (entry.target.provider === 'openrouter' && returned.servedBy?.toLowerCase() !== entry.target.servedBy?.toLowerCase());
      if (returned.serviceTier && returned.serviceTier !== (entry.target.provider === 'anthropic' ? 'standard' : 'default')) {
        billing.billingError = 'Unexpected service tier';
      }
      if (entry.target.anthropicStandardGlobal && ((returned.inferenceGeo && returned.inferenceGeo !== 'global')
          || (returned.speed && returned.speed !== 'standard'))) billing.billingError = 'Unexpected Anthropic inference billing mode';
      const validation = category || identityMismatch ? null : validateCase(entry.prepared, raw);
      entry.outcome = {
        attemptedAt, status: validation?.validation.status ?? 'error',
        category: identityMismatch ? 'unexpected_model_or_upstream' : category,
        jsonParsed: jsonParsed(raw), missingFields: missingRequired(raw, entry.sentSchema), rawOutput: raw, rawOutputSha256: sha256(raw),
        metrics, ...billing, validation,
      };
      input.campaign?.settle({
        caseId: entry.id, status: entry.outcome.status, estimatedCostUsd: entry.target.provider === 'ollama' ? 0
          : identityMismatch || billing.billingError ? null : billing.estimatedCostUsd,
      });
      if (identityMismatch || billing.billingError) return finish('stopped', identityMismatch ? 'Unexpected model or upstream' : billing.billingError);
    } catch (error) {
      const category = errorCategory(error);
      // A transport or provider failure may still have been billed. Do not refund the reservation or retry.
      entry.outcome = { attemptedAt, status: 'error', category, jsonParsed: null, missingFields: null,
        rawOutput: null, rawOutputSha256: null, metrics, ...billing, validation: null };
      return finish('stopped', category);
    }
    input.persist?.(snapshot('running'));
  }
  return finish('completed');
}
