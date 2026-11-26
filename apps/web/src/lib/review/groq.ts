import { OUTPUT_JSON_SCHEMA, type BuiltPrompt } from './prompt';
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
}

interface GroqCompletion {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

/** Strip a caller-supplied secret, then apply the repository redactor. Safe to persist. */
export function sanitizeProviderError(message: string, secret?: string): string {
  let text = message;
  if (secret && secret.length >= 8) text = text.split(secret).join('[REDACTED]');
  return redactText(text).text.replace(/\s+/g, ' ').slice(0, 500);
}

function formatGroqHttpError(status: number, bodyText: string, secret: string): string {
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
  const structural = failedGeneration.length > 0 ? schemaGapReport(failedGeneration) : '';
  const parts = [`Groq HTTP ${status}`];
  if (code) parts.push(`code=${code}`);
  if (failedChars !== null) parts.push(`failed_generation_chars=${failedChars}`);
  if (structural) parts.push(structural);
  if (missing.length > 0 && !structural.includes('missing_properties=')) parts.push(`missing_properties=${missing.join(',')}`);
  if (!code && !structural && missing.length === 0) parts.push(sanitizeProviderError(message.slice(0, 180), secret));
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

const ROOT_REQUIRED = ['schemaVersion', 'recommendedAlternativeId', 'humanDecisionNeeded', 'summary', 'uncertainties', 'claims'];
const CLAIM_REQUIRED = ['id', 'text', 'type', 'key', 'citations', 'confidence', 'basis', 'spans'];

/** Field names and lengths only. Values from the failed generation are not returned. */
function schemaGapReport(failed: string): string {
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
  const missing = ROOT_REQUIRED.filter((key) => !Object.prototype.hasOwnProperty.call(obj, key));
  const limits: string[] = [];
  const checkLen = (path: string, text: unknown, max: number) => {
    if (typeof text === 'string' && text.length > max) limits.push(`${path}.length=${text.length}>${max}`);
  };
  checkLen('summary', obj.summary, 600);
  checkLen('humanDecisionNeeded', obj.humanDecisionNeeded, 400);
  if (Array.isArray(obj.uncertainties) && obj.uncertainties.length > 4) limits.push(`uncertainties.count=${obj.uncertainties.length}>4`);
  if (Array.isArray(obj.claims) && obj.claims.length > 6) limits.push(`claims.count=${obj.claims.length}>6`);
  const claimGaps: string[] = [];
  if (Array.isArray(obj.claims)) {
    obj.claims.forEach((claim, index) => {
      if (!claim || typeof claim !== 'object' || Array.isArray(claim)) {
        claimGaps.push(`claims[${index}]=not-object`);
        return;
      }
      const row = claim as Record<string, unknown>;
      const absent = CLAIM_REQUIRED.filter((key) => !Object.prototype.hasOwnProperty.call(row, key));
      if (absent.length) claimGaps.push(`claims[${index}].missing=${absent.join('+')}`);
      checkLen(`claims[${index}].text`, row.text, 300);
      checkLen(`claims[${index}].id`, row.id, 8);
      if (Array.isArray(row.spans)) {
        if (row.spans.length > 4) limits.push(`claims[${index}].spans.count=${row.spans.length}>4`);
        row.spans.forEach((span, spanIndex) => checkLen(`claims[${index}].spans[${spanIndex}]`, span, 180));
      }
    });
  }
  const parts: string[] = [];
  if (missing.length) parts.push(`missing_properties=${missing.join(',')}`);
  if (claimGaps.length) parts.push(claimGaps.slice(0, 4).join(' '));
  if (limits.length) parts.push(`invalid_fields=${limits.slice(0, 6).join(',')}`);
  return parts.join(' ') || 'schema_gap=none_detected_in_keys';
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
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): Promise<Pick<LlmResult, 'raw' | 'promptTokens' | 'outputTokens' | 'latencyMs'>> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? defaultSleep;
  const started = Date.now();
  const endpoint = `${(input.baseUrl ?? GROQ_CHAT_URL).replace(/\/$/, '')}`;
  const url = endpoint.endsWith('/chat/completions') ? endpoint : `${endpoint}/chat/completions`;
  const body = JSON.stringify({
    model: input.model,
    messages: [
      { role: 'system', content: input.prompt.system },
      { role: 'user', content: input.prompt.user },
    ],
    temperature: GROQ_GENERATION.temperature,
    seed: GROQ_GENERATION.seed,
    max_completion_tokens: GROQ_GENERATION.maxOutputTokens,
    reasoning_effort: GROQ_GENERATION.reasoningEffort,
    include_reasoning: GROQ_GENERATION.includeReasoning,
    response_format: groqResponseFormat(OUTPUT_JSON_SCHEMA),
  });
  let attempt = 0;
  for (;;) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${input.apiKey}`, 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError') throw new Error(`Groq request timed out after ${input.timeoutMs}ms`);
      throw new Error(sanitizeProviderError(error instanceof Error ? error.message : 'Groq request failed', input.apiKey));
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 429 && attempt < 2) {
      const wait = retryAfterMs(response, attempt);
      if (wait !== null) {
        attempt += 1;
        await sleep(wait);
        continue;
      }
    }
    const bodyText = await response.text();
    if (!response.ok) {
      throw new Error(formatGroqHttpError(response.status, bodyText, input.apiKey));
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
        baseUrl: opts.baseUrl,
        fetchImpl: opts.fetchImpl,
        sleep: opts.sleep,
      });
      return { provider: 'groq', model, ...result };
    },
  };
}
