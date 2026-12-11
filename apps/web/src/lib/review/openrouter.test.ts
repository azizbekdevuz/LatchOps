import { describe, expect, it, vi } from 'vitest';
import { quantizationFromModelId } from './llm';
import { ollamaProvider } from './llm';
import { openRouterProvider } from './openrouter';
import { outputSchemaForPipeline, SYSTEM_PROMPT_V3, SYSTEM_PROMPT_V3_FEW_SHOT, V3_FEW_SHOT_EXAMPLES, buildPrompt } from './prompt';
import { benchmarkErrorCategory, benchmarkFileName, parseBenchmarkConfig } from './benchmark';
import type { BuiltPrompt } from './prompt';

const KEY = 'sk-or-testkeytestkeytestkey123456';

function prompt(): BuiltPrompt {
  return {
    mode: 'direct',
    system: 'Return JSON only.',
    user: 'PORT=8443',
    contextIds: ['E1'],
    evidenceIds: ['E1'],
    knowledgeIds: [],
    retrievalQuery: null,
    factEvidenceIds: ['E1'],
  };
}

describe('openRouterProvider', () => {
  it('pins the upstream provider and records the reported model and cost', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        model: string;
        provider?: { order: string[]; allow_fallbacks: boolean };
        response_format: { type: string };
      };
      expect(body.model).toBe('openai/gpt-oss-20b');
      expect(body.provider).toEqual({
        require_parameters: true,
        order: ['groq'],
        allow_fallbacks: false,
      });
      expect(body.response_format.type).toBe('json_schema');
      expect(init?.headers).toMatchObject({ Authorization: `Bearer ${KEY}` });
      return new Response(JSON.stringify({
        model: 'openai/gpt-oss-20b',
        provider: 'groq',
        choices: [{ message: { content: '{"summary":"ok"}' } }],
        usage: { prompt_tokens: 11, completion_tokens: 4, cost: 0.00012 },
      }), { status: 200 });
    });
    const result = await openRouterProvider({
      apiKey: KEY,
      model: 'openai/gpt-oss-20b',
      pin: 'groq',
      consent: 'fixture',
      schema: outputSchemaForPipeline(3),
      fetchImpl: fetchImpl as typeof fetch,
    }).complete(prompt());
    expect(result.provider).toBe('openrouter');
    expect(result.model).toBe('openai/gpt-oss-20b');
    expect(result.actualModel).toBe('openai/gpt-oss-20b');
    expect(result.servedBy).toBe('groq');
    expect(result.costUsd).toBe(0.00012);
    expect(result.quantization).toBeNull();
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it('fails clearly when structured output is unavailable and does not invent a cost', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      error: { message: `response_format is not supported ${KEY}` },
    }), { status: 400 }));
    await expect(openRouterProvider({
      apiKey: KEY,
      model: 'example/plain',
      consent: 'fixture',
      fetchImpl: fetchImpl as typeof fetch,
    }).complete(prompt())).rejects.toThrow(/does not provide the requested structured output/);
    await expect(openRouterProvider({
      apiKey: KEY,
      model: 'example/plain',
      consent: 'fixture',
      fetchImpl: fetchImpl as typeof fetch,
    }).complete(prompt())).rejects.not.toThrow(new RegExp(KEY));
  });

  it('sets exact routing and pricing controls for a budgeted experiment', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      model: 'openai/gpt-oss-120b', provider: 'Groq',
      choices: [{ finish_reason: 'length', message: { content: '{' } }],
      usage: { prompt_tokens: 20, completion_tokens: 30, completion_tokens_details: { reasoning_tokens: 10 }, cost: 0.00001 },
    }));
    const maxPrice = { prompt: 0.33, completion: 0.71, request: 0 };
    const opts = { apiKey: KEY, model: 'openai/gpt-oss-120b', consent: 'fixture' as const, fetchImpl, budgeted: true };
    await expect(openRouterProvider(opts).complete(prompt())).rejects.toThrow(/pin and price ceilings/);
    const result = await openRouterProvider({ ...opts, pin: 'groq', maxPrice, maxOutputTokens: 30, reasoningEffort: 'low' }).complete(prompt());
    expect(result).toMatchObject({ servedBy: 'Groq', reasoningTokens: 10, stopReason: 'length', costUsd: 0.00001 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const request = fetchImpl.mock.calls[0][1];
    expect(request?.redirect).toBe('error');
    expect(JSON.parse(String(request?.body))).toMatchObject({
      max_tokens: 30, transforms: [], reasoning: { effort: 'low', exclude: true },
      provider: { only: ['groq'], order: ['groq'], allow_fallbacks: false, require_parameters: true, max_price: maxPrice },
    });
  });

  it('refuses a missing consent flag and a prompt that still contains a secret', async () => {
    const fetchImpl = vi.fn();
    await expect(openRouterProvider({ apiKey: KEY, model: 'example/model', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(/consent/);
    await expect(openRouterProvider({
      apiKey: KEY,
      model: 'example/model',
      consent: 'granted',
      fetchImpl: fetchImpl as typeof fetch,
    }).complete({ ...prompt(), user: 'AWS_ACCESS_KEY_ID=AKIAZ7QW3EXAMPLE4XYZ' })).rejects.toThrow(/secret-like/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('ollama benchmark models', () => {
  it('reads a known quantization tag and does not download a missing model', async () => {
    expect(quantizationFromModelId('qwen2.5:3b')).toBeNull();
    expect(quantizationFromModelId('qwen2.5:3b-q4_K_M')).toBe('q4_K_M');
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).not.toContain('/api/pull');
      if (url.endsWith('/api/show')) return new Response('missing', { status: 404 });
      throw new Error('chat should not run');
    });
    await expect(ollamaProvider({
      model: 'qwen2.5:3b-q4_K_M',
      requireInstalled: true,
      fetchImpl: fetchImpl as typeof fetch,
    }).complete(prompt())).rejects.toThrow(/does not download models/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('records the quantization reported by the local runtime', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/api/show')) {
        return new Response(JSON.stringify({ details: { quantization_level: 'Q4_K_M' } }), { status: 200 });
      }
      return new Response(`${JSON.stringify({ message: { content: '{"ok":true}' }, done: true, prompt_eval_count: 3, eval_count: 2 })}\n`, { status: 200 });
    });
    const result = await ollamaProvider({
      model: 'qwen2.5:3b',
      requireInstalled: true,
      fetchImpl: fetchImpl as typeof fetch,
    }).complete(prompt());
    expect(result.quantization).toBe('Q4_K_M');
    expect(result.costUsd).toBeNull();
    expect(result.actualModel).toBe('qwen2.5:3b');
  });
});

describe('v3 prompt variants', () => {
  it('keeps the baseline prompt unchanged and adds an uncertainty example only for few-shot', () => {
    expect(SYSTEM_PROMPT_V3_FEW_SHOT.startsWith(SYSTEM_PROMPT_V3)).toBe(true);
    expect(SYSTEM_PROMPT_V3).not.toContain('Example 1');
    expect(V3_FEW_SHOT_EXAMPLES[1].claims[0].basis).toBe('unknown');
    expect(V3_FEW_SHOT_EXAMPLES[1].claims[0].confidence).toBe('low');
    const baseline = buildPrompt([], 'direct', { pipeline: 3 });
    const fewShot = buildPrompt([], 'direct', { pipeline: 3, promptVariant: 'few-shot' });
    expect(baseline.system).toBe(SYSTEM_PROMPT_V3);
    expect(fewShot.system).toContain('basis":"unknown"');
    expect(() => buildPrompt([], 'direct', { pipeline: 2, promptVariant: 'few-shot' })).toThrow(/only defined for pipeline v3/);
  });
});

describe('benchmark config', () => {
  it('requires an explicit provider and model and writes outside the frozen results', () => {
    expect(() => parseBenchmarkConfig({})).toThrow(/REVIEW_BENCH_PROVIDER/);
    const config = parseBenchmarkConfig({
      REVIEW_BENCH_PROVIDER: 'openrouter',
      REVIEW_BENCH_MODEL: 'openai/gpt-oss-20b',
      REVIEW_BENCH_PIN: 'groq',
    });
    expect(config.scenarioIds).toEqual(['S03', 'S07', 'S09', 'S10']);
    expect(config.pipeline).toBe(3);
    expect(config.pin).toBe('groq');
    expect(benchmarkFileName(config)).toBe('benchmark-openrouter-openai_gpt-oss-20b-baseline.json');
    const first = benchmarkFileName(config, 'same-time-first-id');
    const second = benchmarkFileName(config, 'same-time-second-id');
    expect(first).toBe('benchmark-openrouter-openai_gpt-oss-20b-baseline-same-time-first-id.json');
    expect(second).not.toBe(first);
    expect(benchmarkErrorCategory({ error: 'OpenRouter model example does not provide the requested structured output.', validationStatus: 'error', schemaValid: false })).toBe('structured_output');
    expect(benchmarkErrorCategory({ error: null, validationStatus: 'rejected', schemaValid: true })).toBe('validation');
    expect(benchmarkErrorCategory({ error: 'OpenRouter HTTP 500 unavailable', validationStatus: 'error', schemaValid: false })).toBe('provider');
  });
});
