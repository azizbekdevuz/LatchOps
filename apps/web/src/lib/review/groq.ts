import { OUTPUT_JSON_SCHEMA, type BuiltPrompt } from './prompt';
import { detectSecrets, redactText } from './redact';
import { EXPLANATION_SAMPLING, type LlmProvider, type LlmResult } from './llm';

/** Documented Groq model that supports strict structured outputs. Override with REVIEW_GROQ_MODEL. */
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
export const DEFAULT_GROQ_TIMEOUT_MS = 120_000;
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
  return redactText(text).text.replace(/\s+/g, ' ').slice(0, 240);
}

/**
 * Groq strict mode requires every property to be required and objects to set additionalProperties: false.
 * Nullable fields become anyOf. The review validator still accepts the same explanation shape.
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

function tighten(node: unknown): void {
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  if (Array.isArray(record.type) && record.type.includes('null')) {
    const nonNull = record.type.filter((entry) => entry !== 'null');
    delete record.type;
    record.anyOf = [...nonNull.map((entry) => ({ type: entry })), { type: 'null' }];
  }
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
    temperature: EXPLANATION_SAMPLING.temperature,
    seed: EXPLANATION_SAMPLING.seed,
    max_completion_tokens: EXPLANATION_SAMPLING.maxOutputTokens,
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
      throw new Error(sanitizeProviderError(`Groq HTTP ${response.status}: ${bodyText.slice(0, 300)}`, input.apiKey));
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
