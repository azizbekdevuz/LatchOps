import { detectSecrets } from './redact';
import { groqResponseFormat, GROQ_GENERATION, sanitizeProviderError } from './groq';
import { OUTPUT_JSON_SCHEMA, type BuiltPrompt } from './prompt';
import { quantizationFromModelId, type LlmProvider, type LlmResult } from './llm';

export const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-oss-20b';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

export const OPENROUTER_CONFIGURATION =
  'Set the OPENROUTER_API_KEY environment variable for the benchmark process. Set REVIEW_BENCH_MODEL to the model id and, when pinning, REVIEW_BENCH_PIN to the upstream provider slug. Do not commit the key.';

export interface OpenRouterProviderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  consent?: 'fixture' | 'granted';
  schema?: unknown;
  /** Upstream provider slug. When set, fallbacks are disabled. */
  pin?: string | null;
  maxOutputTokens?: number;
  maxPrice?: { prompt: number; completion: number; request: number };
  reasoningEffort?: 'low' | 'medium' | 'high';
  /** Experiment mode uses exact allowlisting, no fallback, and no automatic transforms. */
  budgeted?: boolean;
}

interface OpenRouterCompletion {
  model?: string;
  provider?: string;
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number; completion_tokens_details?: { reasoning_tokens?: number } };
  error?: { message?: string };
}

function assertConsent(consent: OpenRouterProviderOptions['consent'], prompt: BuiltPrompt): void {
  if (consent !== 'fixture' && consent !== 'granted') {
    throw new Error('OpenRouter refused the call. Non-fixture repositories require consent recorded by the review service (consent: "granted"). The built-in demo uses consent: "fixture".');
  }
  const residual = detectSecrets(`${prompt.system}\n${prompt.user}`);
  if (residual.length > 0) {
    throw new Error(`OpenRouter refused the call because the prompt still contains secret-like values (${residual.join(', ')}).`);
  }
}

function failOpenRouter(status: number, bodyText: string, model: string, pin: string | null, secret: string): never {
  let message = bodyText.slice(0, 300);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    if (parsed.error?.message) message = parsed.error.message;
  } catch {
    message = bodyText.slice(0, 300);
  }
  const safe = sanitizeProviderError(message, secret);
  if (pin && /provider|no allowed|not available/i.test(message)) {
    throw new Error(`OpenRouter could not pin provider ${pin} for model ${model}. ${safe}`);
  }
  if (!/json_validate|failed_generation|does not match the expected schema/i.test(message) && /response_format|json_schema|structured output|does not support/i.test(message)) {
    throw new Error(`OpenRouter model ${model} does not provide the requested structured output. ${safe}`);
  }
  throw new Error(sanitizeProviderError(`OpenRouter HTTP ${status} ${safe}`, secret));
}

export async function openRouterChat(input: {
  apiKey: string;
  model: string;
  prompt: BuiltPrompt;
  timeoutMs: number;
  schema?: unknown;
  pin?: string | null;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  maxOutputTokens?: number;
  maxPrice?: OpenRouterProviderOptions['maxPrice'];
  reasoningEffort?: OpenRouterProviderOptions['reasoningEffort'];
  budgeted?: boolean;
}): Promise<Pick<LlmResult, 'raw' | 'promptTokens' | 'outputTokens' | 'latencyMs' | 'actualModel' | 'servedBy' | 'costUsd' | 'reasoningTokens' | 'stopReason'>> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const started = Date.now();
  const pin = input.pin?.trim() || null;
  if (input.budgeted && (!pin || !input.maxPrice)) throw new Error('Budgeted OpenRouter requires an upstream pin and price ceilings');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);
  try {
    const response = await fetchImpl(input.baseUrl ?? OPENROUTER_URL, {
      method: 'POST',
      ...(input.budgeted ? { redirect: 'error' as const } : {}),
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: input.model,
        messages: [
          { role: 'system', content: input.prompt.system },
          { role: 'user', content: input.prompt.user },
        ],
        temperature: GROQ_GENERATION.temperature,
        seed: GROQ_GENERATION.seed,
        max_tokens: input.maxOutputTokens ?? GROQ_GENERATION.maxOutputTokens,
        ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort, exclude: true } } : {}),
        ...(input.budgeted ? { transforms: [] } : {}),
        response_format: groqResponseFormat(input.schema ?? OUTPUT_JSON_SCHEMA),
        provider: {
          require_parameters: true,
          ...(pin ? { order: [pin], allow_fallbacks: false } : {}),
          ...(input.budgeted ? { only: [pin], max_price: input.maxPrice } : {}),
        },
      }),
    });
    const bodyText = await response.text();
    if (!response.ok) failOpenRouter(response.status, bodyText, input.model, pin, input.apiKey);
    let parsed: OpenRouterCompletion;
    try {
      parsed = JSON.parse(bodyText) as OpenRouterCompletion;
    } catch {
      throw new Error('OpenRouter returned a body that is not JSON');
    }
    const raw = parsed.choices?.[0]?.message?.content ?? '';
    if (!raw.trim()) throw new Error(sanitizeProviderError(parsed.error?.message || 'OpenRouter returned no message content', input.apiKey));
    return {
      raw,
      promptTokens: parsed.usage?.prompt_tokens ?? null,
      outputTokens: parsed.usage?.completion_tokens ?? null,
      latencyMs: Date.now() - started,
      actualModel: typeof parsed.model === 'string' ? parsed.model : null,
      servedBy: typeof parsed.provider === 'string' ? parsed.provider : null,
      costUsd: typeof parsed.usage?.cost === 'number' ? parsed.usage.cost : null,
      reasoningTokens: parsed.usage?.completion_tokens_details?.reasoning_tokens ?? null,
      stopReason: parsed.choices?.[0]?.finish_reason ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function openRouterProvider(opts: OpenRouterProviderOptions = {}): LlmProvider {
  const model = opts.model?.trim() || process.env.REVIEW_BENCH_MODEL?.trim() || '';
  if (!model) throw new Error('OpenRouter requires an explicit model id in REVIEW_BENCH_MODEL.');
  const timeoutMs = opts.timeoutMs ?? 120_000;
  return {
    id: 'openrouter',
    model,
    local: false,
    async complete(prompt) {
      assertConsent(opts.consent, prompt);
      const apiKey = (opts.apiKey ?? process.env.OPENROUTER_API_KEY ?? '').trim();
      if (!apiKey || apiKey.startsWith('<')) throw new Error(OPENROUTER_CONFIGURATION);
      const result = await openRouterChat({
        apiKey,
        model,
        prompt,
        timeoutMs,
        schema: opts.schema,
        pin: opts.pin,
        baseUrl: opts.baseUrl,
        fetchImpl: opts.fetchImpl,
        maxOutputTokens: opts.maxOutputTokens,
        maxPrice: opts.maxPrice,
        reasoningEffort: opts.reasoningEffort,
        budgeted: opts.budgeted,
      });
      return { provider: 'openrouter', model, quantization: quantizationFromModelId(model), ...result };
    },
  };
}
