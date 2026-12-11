import { describe, expect, it, vi } from 'vitest';
import { directProvider, directWireSchema } from './direct-providers';
import { buildPrompt, outputSchemaForPipeline } from './prompt';
import { StructuredInterpretationSchema, STRUCTURED_OUTPUT_JSON_SCHEMA } from './structured-pipeline';

const credential = 'mock-key-not-a-real-token';
const prompt = buildPrompt([], 'direct', { pipeline: 3 });
const options = { apiKey: credential, model: 'mock-model', consent: 'fixture' as const, maxOutputTokens: 2048, schema: outputSchemaForPipeline(3) };
const respond = (payload: unknown) => Response.json(payload);

describe('direct provider contracts', () => {
  it('sends Anthropic Messages output_config and accounts for cache input without estimating reasoning from its summary', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond({
      model: 'mock-model', stop_reason: 'end_turn',
      content: [{ type: 'thinking', thinking: 'hidden summary' }, { type: 'text', text: '{"ok":true}' }],
      usage: { input_tokens: 100, output_tokens: 150, cache_read_input_tokens: 20, output_tokens_details: { thinking_tokens: 44 },
        inference_geo: 'global', speed: 'standard', service_tier: 'standard' },
    }));
    const result = await directProvider('anthropic', { ...options, fetchImpl, thinkingBudget: 1024, anthropicStandardGlobal: true }).complete(prompt);
    expect(result).toMatchObject({ raw: '{"ok":true}', promptTokens: 120, uncachedInputTokens: 100, cacheReadTokens: 20,
      cacheWriteTokens: null, outputTokens: 150, reasoningTokens: 44, stopReason: 'end_turn', servedBy: 'anthropic', serviceTier: 'standard' });
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(request?.headers).toMatchObject({ 'x-api-key': credential, 'anthropic-version': '2023-06-01' });
    expect(JSON.parse(String(request?.body))).toMatchObject({
      max_tokens: 2048, system: prompt.system, thinking: { type: 'enabled', budget_tokens: 1024 },
      inference_geo: 'global', speed: 'standard', service_tier: 'standard_only',
      output_config: { format: { type: 'json_schema', schema: { additionalProperties: false } } },
    });
  });

  it('uses Responses structured output and includes reasoning tokens in the reported output total', async () => {
    const id = 'F' + 'a'.repeat(24);
    const ref = { factIds: [id] };
    const value = {
      schemaVersion: 'structured-facts-v1', interpretation: { ...ref, kind: 'competing-values' },
      risks: [], uncertainties: [{ ...ref, kind: 'intended-values' }], humanDecisionNeeded: { ...ref, kind: 'choose-values' },
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond({
      model: 'mock-model', status: 'completed',
      output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }],
      usage: { input_tokens: 420, output_tokens: 90, input_tokens_details: { cache_write_tokens: 0 }, output_tokens_details: { reasoning_tokens: 30 } },
    }));
    const result = await directProvider('openai', { ...options, schema: STRUCTURED_OUTPUT_JSON_SCHEMA, fetchImpl, effort: 'low', disablePromptCaching: true }).complete(prompt);
    expect(StructuredInterpretationSchema.safeParse(JSON.parse(result.raw)).success).toBe(true);
    expect(result).toMatchObject({ promptTokens: 420, outputTokens: 90, reasoningTokens: 30, cacheWriteTokens: 0, actualModel: 'mock-model' });
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(request?.headers).toMatchObject({ Authorization: 'Bearer ' + credential });
    const body = JSON.parse(String(request?.body));
    expect(body).toMatchObject({ store: false, service_tier: 'default', truncation: 'disabled', prompt_cache_options: { mode: 'explicit' },
      max_output_tokens: 2048, reasoning: { effort: 'low' }, text: { format: { strict: true } } });
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('seed');
  });

  it('converts nullable types, preserves enums, and rejects unsupported schema constructs', () => {
    expect(directWireSchema({ type: ['string', 'null'], maxLength: 30 })).toEqual({ anyOf: [{ type: 'string' }, { type: 'null' }] });
    expect(directWireSchema({ type: 'integer', const: 1 })).toEqual({ type: 'integer', enum: [1] });
    expect(() => directWireSchema({ type: 'string', not: { const: 'x' } })).toThrow(/Unsupported/);
    expect(() => directProvider('openai', { ...options, temperature: 0, effort: 'low' })).toThrow(/temperature/);
    expect(() => directProvider('openai', { ...options, thinkingBudget: 1024 })).toThrow(/OpenAI/);
    expect(() => directProvider('anthropic', { ...options, thinkingBudget: 2048 })).toThrow(/Anthropic/);
  });

  it.each(['anthropic', 'openai'] as const)('fails safely on credentials, HTTP errors, and timeouts for %s', async (provider) => {
    const fetchImpl = vi.fn<typeof fetch>();
    for (const apiKey of ['', '<secret>', 'not a token']) {
      await expect(directProvider(provider, { ...options, fetchImpl, apiKey }).complete(prompt)).rejects.toThrow(/credential/);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    for (const [status, body, category] of [
      [401, 'invalid key ' + credential, 'authentication'],
      [429, 'rate limited ' + credential, 'rate_limit'],
      [400, 'invalid reasoning parameter', 'invalid_parameters'],
      [400, 'unsupported json_schema', 'unsupported_schema'],
    ] as const) {
      fetchImpl.mockResolvedValueOnce(new Response(body, { status }));
      const error = await directProvider(provider, { ...options, fetchImpl }).complete(prompt).catch((e: unknown) => String(e));
      expect(error).toBe('Error: ' + category + ' HTTP ' + status);
    }
    fetchImpl.mockImplementationOnce(async (_url, request) => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      request?.signal?.throwIfAborted();
      throw new Error('unreachable');
    });
    await expect(directProvider(provider, { ...options, fetchImpl, timeoutMs: 1 }).complete(prompt)).rejects.toThrow('timeout');
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it.each(['anthropic', 'openai'] as const)('preserves partial responses and does not invent usage for %s', async (provider) => {
    const content = provider === 'anthropic' ? { content: [{ type: 'text', text: '{' }], stop_reason: 'max_tokens' }
      : { output: [{ type: 'message', content: [{ type: 'output_text', text: '{' }] }], status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(content));
    const result = await directProvider(provider, { ...options, fetchImpl }).complete(prompt);
    expect(result).toMatchObject({ raw: '{', promptTokens: null, outputTokens: null, reasoningTokens: null });
    expect(result.stopReason).toMatch(/max.*tokens/);
  });
});
