import { OUTPUT_JSON_SCHEMA, type BuiltPrompt } from './prompt';

export interface LlmResult {
  provider: string;
  model: string;
  raw: string;
  promptTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  /** Model id returned by the API. Null when the response does not name one. */
  actualModel?: string | null;
  /** Upstream host named by the API. Null when the response does not name one. */
  servedBy?: string | null;
  /** Known quantizer tag or local runtime field. Null when neither is available. */
  quantization?: string | null;
  /** Reported USD cost. Null when the API does not report a price. */
  costUsd?: number | null;
  reasoningTokens?: number | null;
  stopReason?: string | null;
  /** Subset of input tokens, except Anthropic cache writes which are separately priced. */
  cacheWriteTokens?: number | null;
  cacheReadTokens?: number | null;
  uncachedInputTokens?: number | null;
  requestId?: string | null;
  inferenceGeo?: string | null;
  speed?: string | null;
  serviceTier?: string | null;
}

export interface LlmProvider {
  id: string;
  model: string;
  /** True when the endpoint is on this machine; recorded on the consent. */
  local: boolean;
  complete(prompt: BuiltPrompt): Promise<LlmResult>;
}

const DEFAULT_TIMEOUT_MS = 600_000;
/** Caps runaway generations; a valid explanation is far below this. Direct and RAG share this budget. */
export const MAX_OUTPUT_TOKENS = 1200;
/** Identical settings for every explanation call. The fixture provider does not sample; a live provider must. */
export const EXPLANATION_SAMPLING = { temperature: 0, seed: 7, maxOutputTokens: MAX_OUTPUT_TOKENS } as const;

const KNOWN_QUANTIZATION = ['q4_K_M', 'q5_K_M', 'q3_K_L', 'q3_K_M', 'q3_K_S', 'q4_K_S', 'q5_K_S', 'q6_K', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0', 'q2_K', 'fp16', 'bf16', 'f16'];

/** Quantization named by the model id. A bare name such as `qwen2.5:3b` returns null. */
export function quantizationFromModelId(model: string): string | null {
  const haystack = model.toLowerCase();
  return KNOWN_QUANTIZATION.find((tag) => haystack.includes(tag.toLowerCase())) ?? null;
}

export function ollamaProvider(opts: {
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  /** Defaults to the v1 schema. A benchmark passes the pipeline schema. */
  schema?: unknown;
  fetchImpl?: typeof fetch;
  /** Explicit tag from the caller. This is not inferred. */
  quantization?: string | null;
  /** Benchmark runs set this. The live provider does not pull a missing model. */
  requireInstalled?: boolean;
  maxOutputTokens?: number;
  contextWindow?: number;
} = {}): LlmProvider {
  const baseUrl = (opts.baseUrl ?? process.env.REVIEW_OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  const model = opts.model ?? process.env.REVIEW_OLLAMA_MODEL ?? 'qwen2.5:3b';
  const timeoutMs = opts.timeoutMs ?? (Number(process.env.REVIEW_OLLAMA_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);
  const host = new URL(baseUrl).hostname;
  const fetchImpl = opts.fetchImpl ?? fetch;
  return {
    id: 'ollama',
    model,
    local: host === '127.0.0.1' || host === 'localhost' || host === '::1',
    async complete(prompt) {
      const installed = opts.requireInstalled ? await readInstalledOllamaModel(baseUrl, model, fetchImpl, timeoutMs) : null;
      const quantization = opts.quantization ?? installed?.quantization ?? quantizationFromModelId(model);
      const result = await ollamaChat({
        baseUrl,
        model,
        timeoutMs,
        system: prompt.system,
        user: prompt.user,
        format: opts.schema ?? OUTPUT_JSON_SCHEMA,
        fetchImpl,
        maxOutputTokens: opts.maxOutputTokens,
        contextWindow: opts.contextWindow,
      });
      return { provider: 'ollama', model, quantization, actualModel: model, servedBy: null, costUsd: null, ...result };
    },
  };
}

async function readInstalledOllamaModel(baseUrl: string, model: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<{ quantization: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${baseUrl}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ name: model }),
    });
    if (response.status === 404) {
      throw new Error(`Ollama model ${model} is not installed. This run does not download models.`);
    }
    if (!response.ok) throw new Error(`Ollama HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    const body = await response.json() as { details?: { quantization_level?: unknown } };
    const level = body.details?.quantization_level;
    return { quantization: typeof level === 'string' && level.trim() ? level.trim() : null };
  } finally {
    clearTimeout(timer);
  }
}

/** One deterministic (temperature 0, seed 7) chat call against a local Ollama runtime. */
export async function ollamaChat(input: {
  baseUrl: string;
  model: string;
  system: string;
  user: string;
  format: unknown;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  maxOutputTokens?: number;
  contextWindow?: number;
}): Promise<Pick<LlmResult, 'raw' | 'promptTokens' | 'outputTokens' | 'latencyMs' | 'stopReason'>> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const response = await (input.fetchImpl ?? fetch)(`${input.baseUrl}/api/chat`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: input.model,
        // Streaming keeps headers flowing; a blocking call on CPU can exceed undici's 300 s header timeout.
        stream: true,
        format: input.format,
        options: {
          temperature: EXPLANATION_SAMPLING.temperature,
          seed: EXPLANATION_SAMPLING.seed,
          num_ctx: input.contextWindow ?? 8192,
          num_predict: input.maxOutputTokens ?? EXPLANATION_SAMPLING.maxOutputTokens,
        },
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: input.user },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`Ollama HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
    const { content, final } = await readOllamaStream(response);
    return {
      raw: content,
      promptTokens: final?.prompt_eval_count ?? null,
      outputTokens: final?.eval_count ?? null,
      latencyMs: Date.now() - started,
      stopReason: final?.done_reason ?? (final ? null : 'incomplete'),
    };
  } finally {
    clearTimeout(timer);
  }
}

interface OllamaChunk {
  message?: { content?: string };
  done?: boolean;
  error?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  done_reason?: string;
}

async function readOllamaStream(response: Response): Promise<{ content: string; final: OllamaChunk | null }> {
  if (!response.body) throw new Error('Ollama returned no body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let final: OllamaChunk | null = null;
  const consume = (line: string) => {
    if (!line.trim()) return;
    const chunk = JSON.parse(line) as OllamaChunk;
    if (chunk.error) throw new Error(`Ollama error: ${chunk.error.slice(0, 200)}`);
    content += chunk.message?.content ?? '';
    if (chunk.done) final = chunk;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      consume(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
    }
  }
  consume(buffer + decoder.decode());
  return { content, final };
}

/**
 * Replays fixed model outputs. Used by tests and the offline demo; results are
 * always labelled provider "fixture" so they cannot be mistaken for a model run.
 */
export function fixtureProvider(respond: (prompt: BuiltPrompt) => string, model = 'fixture'): LlmProvider {
  return {
    id: 'fixture',
    model,
    local: true,
    async complete(prompt) {
      const started = Date.now();
      const raw = respond(prompt);
      return {
        provider: 'fixture',
        model,
        raw,
        promptTokens: estimateTokens(prompt.system + prompt.user),
        outputTokens: estimateTokens(raw),
        latencyMs: Date.now() - started,
      };
    },
  };
}

/** Rough chars/4 estimate, used only where the runtime reports no token count. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function defaultProvider(): LlmProvider {
  return ollamaProvider();
}
