import { OUTPUT_JSON_SCHEMA, type BuiltPrompt } from './prompt';
import { retryDelayFromRateLimit } from './rate-limit';
import { detectSecrets, redactText } from './redact';
import { EXPLANATION_SAMPLING, type LlmProvider, type LlmResult } from './llm';

/** Documented Groq model that supports strict structured outputs. Override with REVIEW_GROQ_MODEL. */
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
export const DEFAULT_GROQ_TIMEOUT_MS = 120_000;
/**
 * gpt-oss default reasoning effort is medium, and those tokens share max_completion_tokens.
 * A 1200-token cap produced HTTP 400 json_validate_failed with failed_generation empty for both
 * S01 modes: no JSON was emitted. Low effort is the documented small reasoning budget.
 * 4096 leaves room for that reasoning plus the explanation. Direct and RAG use this same object.
 * reasoning_format is not sent: Groq documents it as unsupported on gpt-oss.
 */
export const GROQ_GENERATION = {
  temperature: EXPLANATION_SAMPLING.temperature,
  seed: EXPLANATION_SAMPLING.seed,
  maxOutputTokens: 4096,
  reasoningEffort: 'low' as const,
  includeReasoning: false,
};
/** Per-minute 429s are retried. A longer Retry-After is a daily window and is not waited out. */
export const MAX_RATE_LIMIT_WAIT_MS = 20_000;
const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

export const GROQ_CONFIGURATION =
  'Set the GROQ_API_KEY environment variable for the review eval process. Optional variables are REVIEW_GROQ_MODEL (default openai/gpt-oss-20b) and REVIEW_GROQ_TIMEOUT_MS (default 120000). From apps/web, export that variable in the shell, then run: npx vitest run --config vitest.review.config.ts scripts/review/s01-evidence.eval.ts. Do not commit the key.';

export interface GroqProviderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /**
   * `fixture` is only the built-in S01 demo snapshot.
   * `granted` means the review service already recorded consent for this evidence.
   * Any other call is refused before the network.
   */
  consent?: 'fixture' | 'granted';
  /** Provider JSON schema. The default is the v1 schema, including model-authored spans. */
  schema?: unknown;
  /** v2 evaluation sets this so a 429 stays visible and is paced by the runner. */
  surfaceRateLimits?: boolean;
  maxOutputTokens?: number;
}

interface GroqCompletion {
  model?: string;
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
  error?: { message?: string };
}

/** Strip a caller-supplied secret, then apply the repository redactor. Safe to persist. */
export function sanitizeProviderError(message: string, secret?: string): string {
  let text = message;
  if (secret && secret.length >= 8) text = text.split(secret).join('[REDACTED]');
  return redactText(text).text.replace(/\s+/g, ' ').slice(0, 500);
}

function formatGroqHttpError(status: number, bodyText: string, secret: string, headers?: Headers, schema: unknown = OUTPUT_JSON_SCHEMA): string {
  let code = '';
  let failedChars: number | null = null;
  let missing: string[] = [];
  let message = '';
  let failedGeneration = '';
  try {
    const parsed = JSON.parse(bodyText) as { error?: { code?: string; message?: string; failed_generation?: string } };
    code = parsed.error?.code ?? '';
    message = parsed.error?.message ?? '';
    if (typeof parsed.error?.failed_generation === 'string') {
      failedGeneration = parsed.error.failed_generation;
      failedChars = failedGeneration.length;
    }
    missing = missingPropertyNames(message);
  } catch {
    message = '';
  }
  const sent = asSchemaNode(groqResponseFormat(schema).json_schema.schema);
  const structural = failedGeneration.length > 0 ? schemaGapReport(failedGeneration, schema) : '';
  const allowedMissing = missing.filter((name) => requiredSchemaNames(sent).has(name));
  const parts = [`Groq HTTP ${status}`];
  if (code) parts.push(`code=${code}`);
  if (failedChars !== null) parts.push(`failed_generation_chars=${failedChars}`);
  if (structural) parts.push(structural);
  if (allowedMissing.length > 0 && !structural.includes('missing_properties=')) parts.push(`missing_properties=${allowedMissing.join(',')}`);
  if (status === 429) {
    parts.push(`retry_after_ms=${retryDelayFromRateLimit({
      retryAfter: headers?.get('retry-after'),
      resetTokens: headers?.get('x-ratelimit-reset-tokens') ?? headers?.get('x-ratelimit-reset-requests'),
      message,
    })}`);
  }
  if (!code && !structural && allowedMissing.length === 0) parts.push(sanitizeProviderError(message.slice(0, 180), secret));
  return sanitizeProviderError(parts.join(' '), secret);
}

/**
 * Groq strict mode requires every property to be required and objects to set additionalProperties: false.
 * Nullable string fields stay as a type union. The review validator still accepts the same explanation shape.
 */
export function groqResponseFormat(schema: unknown): {
  type: 'json_schema';
  json_schema: { name: string; strict: true; schema: unknown };
} {
  const copy = JSON.parse(JSON.stringify(schema)) as unknown;
  tighten(copy);
  return {
    type: 'json_schema',
    json_schema: { name: 'latchops_explanation', strict: true, schema: copy },
  };
}

function missingPropertyNames(message: string): string[] {
  const at = message.indexOf('missing properties:');
  if (at < 0) return [];
  return [...message.slice(at).matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

interface JsonSchemaNode {
  type?: string | string[];
  const?: unknown;
  enum?: readonly unknown[];
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  properties?: Record<string, JsonSchemaNode>;
  required?: readonly string[];
  items?: JsonSchemaNode;
}

function asSchemaNode(value: unknown): JsonSchemaNode {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as JsonSchemaNode;
}

function schemaTypes(schema: JsonSchemaNode): string[] {
  if (Array.isArray(schema.type)) return schema.type.filter((item): item is string => typeof item === 'string');
  return typeof schema.type === 'string' ? [schema.type] : [];
}

function matchesSchemaType(value: unknown, types: string[]): boolean {
  return types.some((type) => {
    if (type === 'string') return typeof value === 'string';
    if (type === 'boolean') return typeof value === 'boolean';
    if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
    if (type === 'number') return typeof value === 'number' && !Number.isNaN(value);
    if (type === 'null') return value === null;
    if (type === 'array') return Array.isArray(value);
    if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
    return false;
  });
}

function requiredSchemaNames(schema: JsonSchemaNode, into = new Set<string>()): Set<string> {
  for (const name of schema.required ?? []) into.add(name);
  for (const child of Object.values(schema.properties ?? {})) requiredSchemaNames(child, into);
  if (schema.items) requiredSchemaNames(schema.items, into);
  return into;
}

/** Field names, counts, and lengths only. Generation values are not copied into the report. */
function schemaGapReport(failed: string, schema: unknown): string {
  let value: unknown;
  try {
    value = JSON.parse(failed);
  } catch {
    const start = failed.trimStart().charAt(0);
    const shape = start === '{' ? 'object-prefix' : start === '[' ? 'array-prefix' : 'non-json';
    return `json_parse=fail shape=${shape}`;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'root=not-object';
  const obj = value as Record<string, unknown>;
  const sent = asSchemaNode(groqResponseFormat(schema).json_schema.schema);
  const properties = sent.properties ?? {};
  const missing = (sent.required ?? []).filter((key) => !Object.prototype.hasOwnProperty.call(obj, key));
  const extra = Object.keys(obj).filter((key) => !Object.prototype.hasOwnProperty.call(properties, key));
  const limits: string[] = [];
  const objectGaps: string[] = [];
  for (const [key, child] of Object.entries(properties)) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) reportSchemaNode(obj[key], child, key, limits, objectGaps);
  }
  const parts: string[] = [];
  if (missing.length) parts.push(`missing_properties=${missing.join(',')}`);
  if (extra.length) parts.push(`extra_properties=${extra.join(',')}`);
  if (objectGaps.length) parts.push(objectGaps.slice(0, 4).join(' '));
  if (limits.length) parts.push(`invalid_fields=${limits.slice(0, 8).join(',')}`);
  return parts.join(' ') || 'schema_gap=none_detected_in_keys';
}

function reportSchemaNode(value: unknown, schema: JsonSchemaNode, path: string, limits: string[], objectGaps: string[]): void {
  const types = schemaTypes(schema);
  if (types.length > 0 && !matchesSchemaType(value, types)) {
    if (schema.const !== undefined && value !== schema.const) limits.push(path === 'schemaVersion' ? 'schemaVersion.const' : `${path}.const`);
    if (types.includes('object') && path.startsWith('claims[')) objectGaps.push(`${path}=not-object`);
    else limits.push(`${path}.type`);
    return;
  }
  if (schema.const !== undefined && value !== schema.const) limits.push(path === 'schemaVersion' ? 'schemaVersion.const' : `${path}.const`);
  if (schema.enum && typeof value === 'string' && !schema.enum.includes(value)) limits.push(`${path}.enum`);
  if (typeof value === 'string' && typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
    limits.push(`${path}.length=${value.length}>${schema.maxLength}`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) limits.push(`${path}.count=${value.length}>${schema.maxItems}`);
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) limits.push(`${path}.count=${value.length}<${schema.minItems}`);
    if (schema.items) value.forEach((item, index) => reportSchemaNode(item, schema.items as JsonSchemaNode, `${path}[${index}]`, limits, objectGaps));
    return;
  }
  if (value !== null && typeof value === 'object' && schema.properties) {
    const row = value as Record<string, unknown>;
    const absent = (schema.required ?? []).filter((key) => !Object.prototype.hasOwnProperty.call(row, key));
    if (absent.length) objectGaps.push(`${path}.missing=${absent.join('+')}`);
    const unexpected = Object.keys(row).filter((key) => !Object.prototype.hasOwnProperty.call(schema.properties, key));
    if (unexpected.length) objectGaps.push(`${path}.extra=${unexpected.join('+')}`);
    for (const [key, child] of Object.entries(schema.properties)) {
      if (Object.prototype.hasOwnProperty.call(row, key)) reportSchemaNode(row[key], child, `${path}.${key}`, limits, objectGaps);
    }
  }
}

function tighten(node: unknown): void {
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  if (record.type === 'object' && record.properties && typeof record.properties === 'object') {
    const properties = record.properties as Record<string, unknown>;
    record.additionalProperties = false;
    record.required = Object.keys(properties);
    for (const value of Object.values(properties)) tighten(value);
  }
  if (record.items) tighten(record.items);
  if (Array.isArray(record.anyOf)) record.anyOf.forEach(tighten);
}

function retryAfterMs(response: Response, attempt: number): number | null {
  const header = response.headers.get('retry-after');
  const seconds = header === null ? Number.NaN : Number(header);
  const wait = Number.isFinite(seconds) ? seconds * 1000 : Math.min(1000 * 2 ** attempt, MAX_RATE_LIMIT_WAIT_MS);
  if (wait > MAX_RATE_LIMIT_WAIT_MS) return null;
  return wait;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One chat completion. Direct and RAG callers share EXPLANATION_SAMPLING. */
export async function groqChat(input: {
  apiKey: string;
  model: string;
  prompt: BuiltPrompt;
  timeoutMs: number;
  /** Defaults to the v1 explanation schema. */
  schema?: unknown;
  /** When true, a 429 is returned to the caller instead of being retried inside this request. */
  surfaceRateLimits?: boolean;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxOutputTokens?: number;
}): Promise<Pick<LlmResult, 'raw' | 'promptTokens' | 'outputTokens' | 'latencyMs' | 'actualModel' | 'servedBy' | 'costUsd' | 'reasoningTokens' | 'stopReason'>> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? defaultSleep;
  const started = Date.now();
  const endpoint = `${(input.baseUrl ?? GROQ_CHAT_URL).replace(/\/$/, '')}`;
  const url = endpoint.endsWith('/chat/completions') ? endpoint : `${endpoint}/chat/completions`;
  const schema = input.schema ?? OUTPUT_JSON_SCHEMA;
  const body = JSON.stringify({
    model: input.model,
    messages: [
      { role: 'system', content: input.prompt.system },
      { role: 'user', content: input.prompt.user },
    ],
    temperature: GROQ_GENERATION.temperature,
    seed: GROQ_GENERATION.seed,
    max_completion_tokens: input.maxOutputTokens ?? GROQ_GENERATION.maxOutputTokens,
    reasoning_effort: GROQ_GENERATION.reasoningEffort,
    include_reasoning: GROQ_GENERATION.includeReasoning,
    response_format: groqResponseFormat(schema),
  });
  let attempt = 0;
  for (;;) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs);
    let response: Response;
    let bodyText: string;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${input.apiKey}`, 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
      bodyText = await response.text();
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError') throw new Error(`Groq request timed out after ${input.timeoutMs}ms`);
      throw new Error(sanitizeProviderError(error instanceof Error ? error.message : 'Groq request failed', input.apiKey));
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 429 && !input.surfaceRateLimits && attempt < 2) {
      const wait = retryAfterMs(response, attempt);
      if (wait !== null) {
        attempt += 1;
        await sleep(wait);
        continue;
      }
    }
    if (!response.ok) {
      throw new Error(formatGroqHttpError(response.status, bodyText, input.apiKey, response.headers, schema));
    }
    let parsed: GroqCompletion;
    try {
      parsed = JSON.parse(bodyText) as GroqCompletion;
    } catch {
      throw new Error('Groq returned a body that is not JSON');
    }
    const raw = parsed.choices?.[0]?.message?.content ?? '';
    if (!raw.trim()) throw new Error(sanitizeProviderError(parsed.error?.message || 'Groq returned no message content', input.apiKey));
    return {
      raw,
      promptTokens: parsed.usage?.prompt_tokens ?? null,
      outputTokens: parsed.usage?.completion_tokens ?? null,
      latencyMs: Date.now() - started,
      actualModel: typeof parsed.model === 'string' ? parsed.model : null,
      servedBy: null,
      costUsd: null,
      reasoningTokens: parsed.usage?.completion_tokens_details?.reasoning_tokens ?? null,
      stopReason: parsed.choices?.[0]?.finish_reason ?? null,
    };
  }
}

export function groqProvider(opts: GroqProviderOptions = {}): LlmProvider {
  const model = opts.model ?? process.env.REVIEW_GROQ_MODEL ?? DEFAULT_GROQ_MODEL;
  const timeoutMs = opts.timeoutMs ?? (Number(process.env.REVIEW_GROQ_TIMEOUT_MS) || DEFAULT_GROQ_TIMEOUT_MS);
  return {
    id: 'groq',
    model,
    local: false,
    async complete(prompt) {
      if (opts.consent !== 'fixture' && opts.consent !== 'granted') {
        throw new Error('Groq refused the call. Non-fixture repositories require consent recorded by the review service (consent: "granted"). The built-in S01 demo uses consent: "fixture".');
      }
      const residual = detectSecrets(`${prompt.system}\n${prompt.user}`);
      if (residual.length > 0) {
        throw new Error(`Groq refused the call because the prompt still contains secret-like values (${residual.join(', ')}).`);
      }
      const apiKey = (opts.apiKey ?? process.env.GROQ_API_KEY ?? '').trim();
      if (!apiKey || apiKey.startsWith('<')) throw new Error(GROQ_CONFIGURATION);
      const result = await groqChat({
        apiKey,
        model,
        prompt,
        timeoutMs,
        schema: opts.schema,
        surfaceRateLimits: opts.surfaceRateLimits,
        baseUrl: opts.baseUrl,
        fetchImpl: opts.fetchImpl,
        sleep: opts.sleep,
        maxOutputTokens: opts.maxOutputTokens,
      });
      return { provider: 'groq', model, ...result };
    },
  };
}
