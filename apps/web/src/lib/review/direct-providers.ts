import type { LlmProvider, LlmResult } from './llm';
import { detectSecrets } from './redact';

type DirectProvider = 'anthropic' | 'openai';
export type Effort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export interface DirectOptions {
  model: string;
  schema: unknown;
  maxOutputTokens: number;
  timeoutMs?: number;
  apiKey?: string;
  consent?: 'fixture' | 'granted';
  effort?: Effort;
  thinkingBudget?: number;
  adaptiveThinking?: boolean;
  anthropicStandardGlobal?: boolean;
  temperature?: number;
  disablePromptCaching?: boolean;
  fetchImpl?: typeof fetch;
}

/** Portable strict subset. All richer constraints are enforced by local validators. */
export function directWireSchema(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid structured-output schema node');
  const node = value as Record<string, unknown>;
  const types = ['object', 'array', 'string', 'boolean', 'integer', 'number', 'null'];
  if (Array.isArray(node.type)) return { anyOf: node.type.map((type) => directWireSchema({ ...node, type })) };
  if (typeof node.type !== 'string' || !types.includes(node.type)) throw new Error('Unsupported structured-output schema type');
  const allowed = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'minItems', 'maxItems', 'minLength', 'maxLength', 'pattern']);
  if (Object.keys(node).some((key) => !allowed.has(key))) throw new Error('Unsupported structured-output schema feature');
  if (node.type === 'object') {
    if (!node.properties || typeof node.properties !== 'object' || Array.isArray(node.properties)) throw new Error('Invalid object schema');
    const properties = Object.fromEntries(Object.entries(node.properties).map(([key, child]) => [key, directWireSchema(child)]));
    return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
  }
  if (node.type === 'array') return { type: 'array', items: directWireSchema(node.items) };
  return { type: node.type, ...(node.const !== undefined ? { enum: [node.const] } : node.enum ? { enum: node.enum } : {}) };
}

const ENDPOINTS = { anthropic: 'https://api.anthropic.com/v1/messages', openai: 'https://api.openai.com/v1/responses' };
const KEYS = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY' } as const;
const tokenCount = (value: unknown): number | null => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;

export class BenchmarkProviderError extends Error {
  constructor(readonly category: string, readonly status?: number) {
    super(category + (status === undefined ? '' : ' HTTP ' + status));
  }
}

export function directProvider(provider: DirectProvider, opts: DirectOptions): LlmProvider {
  const model = opts.model.trim();
  const max = opts.maxOutputTokens;
  const timeout = opts.timeoutMs ?? 120_000;
  if (!model || !Number.isSafeInteger(max) || max < 1 || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 600_000) {
    throw new Error('Explicit model, positive output limit, and valid timeout required');
  }
  if (opts.temperature !== undefined && (!Number.isFinite(opts.temperature) || opts.temperature < 0
    || opts.temperature > (provider === 'anthropic' ? 1 : 2)
    || opts.effort !== undefined || opts.thinkingBudget !== undefined || opts.adaptiveThinking)) {
    throw new Error('Unsupported temperature or temperature/thinking combination');
  }
  if (provider === 'openai' && (opts.adaptiveThinking || opts.thinkingBudget !== undefined || opts.anthropicStandardGlobal)) {
    throw new Error('Unsupported OpenAI thinking setting');
  }
  if (provider === 'anthropic' && (opts.effort === 'none' || opts.effort === 'minimal'
    || opts.disablePromptCaching
    || (opts.adaptiveThinking && opts.thinkingBudget !== undefined)
    || (opts.thinkingBudget !== undefined && (!Number.isSafeInteger(opts.thinkingBudget) || opts.thinkingBudget < 1024 || opts.thinkingBudget >= max)))) {
    throw new Error('Unsupported Anthropic thinking setting');
  }
  const schema = directWireSchema(opts.schema);
  return {
    id: provider, model, local: false,
    async complete(prompt): Promise<LlmResult> {
      const key = (opts.apiKey ?? process.env[KEYS[provider]] ?? '').trim();
      if (!key || key.startsWith('<') || /\s/.test(key)) throw new BenchmarkProviderError('missing_or_invalid_credential');
      if (opts.consent !== 'fixture' && opts.consent !== 'granted') throw new BenchmarkProviderError('consent_required');
      if (detectSecrets(prompt.system + '\n' + prompt.user).length || (prompt.system + prompt.user).includes(key)) {
        throw new BenchmarkProviderError('unredacted_prompt');
      }
      const temperature = opts.temperature === undefined ? {} : { temperature: opts.temperature };
      const request = provider === 'anthropic' ? {
        model, system: prompt.system, messages: [{ role: 'user', content: prompt.user }], max_tokens: max,
        ...(opts.anthropicStandardGlobal ? { service_tier: 'standard_only', inference_geo: 'global', speed: 'standard' } : {}),
        ...temperature,
        ...(opts.adaptiveThinking ? { thinking: { type: 'adaptive', display: 'omitted' } }
          : opts.thinkingBudget !== undefined ? { thinking: { type: 'enabled', budget_tokens: opts.thinkingBudget } } : {}),
        output_config: { format: { type: 'json_schema', schema }, ...(opts.effort ? { effort: opts.effort } : {}) },
      } : {
        model, instructions: prompt.system, input: prompt.user, max_output_tokens: max, store: false, service_tier: 'default', truncation: 'disabled',
        ...(opts.disablePromptCaching ? { prompt_cache_options: { mode: 'explicit' } } : {}),
        ...temperature, ...(opts.effort ? { reasoning: { effort: opts.effort } } : {}),
        text: { format: { type: 'json_schema', name: 'latchops_explanation', strict: true, schema } },
      };
      const headers: Record<string, string> = provider === 'anthropic'
        ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
        : { Authorization: 'Bearer ' + key };
      const started = Date.now();
      const signal = AbortSignal.timeout(timeout);
      let response: Response;
      let text: string;
      try {
        response = await (opts.fetchImpl ?? fetch)(ENDPOINTS[provider], {
          method: 'POST', redirect: 'error',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(request), signal,
        });
        text = await response.text();
      } catch {
        throw new BenchmarkProviderError(signal.aborted ? 'timeout' : 'transport_error');
      }
      if (!response.ok) {
        const status = response.status;
        const category = status === 401 || status === 403 ? 'authentication' : status === 429 ? 'rate_limit'
          : status === 400 && /json_schema|output_config|response_format|schema/i.test(text) ? 'unsupported_schema'
          : status === 400 ? 'invalid_parameters' : 'provider_error';
        throw new BenchmarkProviderError(category, status);
      }
      let payload: WireResponse;
      try { payload = JSON.parse(text) as WireResponse; } catch { throw new BenchmarkProviderError('invalid_provider_response'); }
      if (!payload || typeof payload !== 'object') throw new BenchmarkProviderError('invalid_provider_response');
      const usage = payload.usage;
      const input = tokenCount(usage?.input_tokens);
      const writes = tokenCount(usage?.cache_creation_input_tokens) ?? 0;
      const reads = tokenCount(usage?.cache_read_input_tokens) ?? 0;
      const validCache = [usage?.cache_creation_input_tokens, usage?.cache_read_input_tokens]
        .every((value) => value === undefined || tokenCount(value) !== null);
      const blocks = provider === 'anthropic' ? payload.content : payload.output?.filter((item) => item.type === 'message').flatMap((item) => item.content ?? []);
      const raw = (blocks ?? []).filter((item) => item.type === (provider === 'anthropic' ? 'text' : 'output_text'))
        .map((item) => typeof item.text === 'string' ? item.text : '').join('');
      const refusal = blocks?.some((item) => item.type === 'refusal');
      const stopReason = provider === 'anthropic' ? payload.stop_reason ?? 'unknown'
        : refusal ? 'refusal' : payload.status === 'incomplete' ? payload.incomplete_details?.reason ?? 'incomplete' : payload.status ?? 'unknown';
      return {
        provider, model, raw, stopReason, latencyMs: Date.now() - started, servedBy: provider,
        actualModel: typeof payload.model === 'string' ? payload.model : null,
        promptTokens: input === null || (provider === 'anthropic' && !validCache) ? null : input + (provider === 'anthropic' ? writes + reads : 0),
        outputTokens: tokenCount(usage?.output_tokens),
        reasoningTokens: tokenCount(provider === 'anthropic' ? usage?.output_tokens_details?.thinking_tokens : usage?.output_tokens_details?.reasoning_tokens),
        cacheWriteTokens: provider === 'anthropic' ? tokenCount(usage?.cache_creation_input_tokens) : tokenCount(usage?.input_tokens_details?.cache_write_tokens),
        ...(provider === 'anthropic' ? { uncachedInputTokens: input, cacheReadTokens: tokenCount(usage?.cache_read_input_tokens),
          inferenceGeo: typeof usage?.inference_geo === 'string' ? usage.inference_geo : null,
          speed: typeof usage?.speed === 'string' ? usage.speed : null } : {}),
        requestId: response.headers.get(provider === 'anthropic' ? 'request-id' : 'x-request-id'),
        serviceTier: provider === 'anthropic' && typeof usage?.service_tier === 'string' ? usage.service_tier
          : typeof payload.service_tier === 'string' ? payload.service_tier : null,
        costUsd: null,
      };
    },
  };
}

interface WireBlock { type?: string; text?: string }
interface WireResponse {
  model?: string;
  content?: WireBlock[];
  stop_reason?: string;
  status?: string;
  service_tier?: string;
  incomplete_details?: { reason?: string };
  output?: Array<{ type?: string; content?: WireBlock[] }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    input_tokens_details?: { cache_write_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number; thinking_tokens?: number };
    inference_geo?: string;
    speed?: string;
    service_tier?: string;
  };
}
