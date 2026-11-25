import { describe, expect, it, vi } from 'vitest';
import type { BuiltPrompt } from './prompt';
import { groqProvider, groqResponseFormat, sanitizeProviderError } from './groq';
import { OUTPUT_JSON_SCHEMA } from './prompt';

const KEY = 'gsk_testkeytestkeytestkey123456';

function prompt(): BuiltPrompt {
  return {
    mode: 'direct',
    system: 'Return JSON only.',
    user: 'Explain the conflict. PORT=8443.',
    contextIds: ['E1'],
    evidenceIds: ['E1'],
    knowledgeIds: [],
    retrievalQuery: null,
    factEvidenceIds: ['E1'],
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

describe('groqResponseFormat', () => {
  it('asks Groq for strict JSON and requires every property', () => {
    const format = groqResponseFormat(OUTPUT_JSON_SCHEMA);
    expect(format.type).toBe('json_schema');
    expect(format.json_schema.strict).toBe(true);
    const schema = format.json_schema.schema as { additionalProperties: boolean; required: string[]; properties: { claims: { items: { required: string[] } } } };
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toContain('schemaVersion');
    expect(schema.properties.claims.items.required).toEqual(expect.arrayContaining(['basis', 'spans']));
  });
});

describe('groqProvider', () => {
  it('sends one structured chat completion and returns token counts', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { model: string; temperature: number; seed: number; max_completion_tokens: number; response_format: { type: string } };
      expect(init?.headers).toMatchObject({ Authorization: `Bearer ${KEY}` });
      expect(parsed.model).toBe('openai/gpt-oss-20b');
      expect(parsed.temperature).toBe(0);
      expect(parsed.seed).toBe(7);
      expect(parsed.max_completion_tokens).toBe(1200);
      expect(parsed.response_format.type).toBe('json_schema');
      return jsonResponse({
        choices: [{ message: { content: '{"summary":"ok"}' } }],
        usage: { prompt_tokens: 11, completion_tokens: 4 },
      });
    });
    const result = await groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch, sleep: async () => undefined }).complete(prompt());
    expect(result.provider).toBe('groq');
    expect(result.model).toBe('openai/gpt-oss-20b');
    expect(result.raw).toContain('summary');
    expect(result.promptTokens).toBe(11);
    expect(result.outputTokens).toBe(4);
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries a short 429 and does not retry a daily window', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'slow down' } }, 429, { 'retry-after': '0' }))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    const result = await groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch, sleep: async () => undefined }).complete(prompt());
    expect(result.raw).toContain('ok');
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const daily = vi.fn(async () => jsonResponse({ error: { message: `limit ${KEY}` } }, 429, { 'retry-after': '86400' }));
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: daily as typeof fetch, sleep: async () => undefined }).complete(prompt())).rejects.toThrow(/429/);
    expect(daily).toHaveBeenCalledTimes(1);
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: daily as typeof fetch, sleep: async () => undefined }).complete(prompt())).rejects.toThrow(/\[REDACTED\]/);
  });

  it('refuses a missing key, a missing consent flag, and a prompt that still contains a secret', async () => {
    const fetchImpl = vi.fn();
    await expect(groqProvider({ apiKey: '', consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(/GROQ_API_KEY/);
    await expect(groqProvider({ apiKey: KEY, fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(/consent/);
    await expect(
      groqProvider({ apiKey: KEY, consent: 'granted', fetchImpl: fetchImpl as typeof fetch }).complete({ ...prompt(), user: 'AWS_ACCESS_KEY_ID=AKIAZ7QW3EXAMPLE4XYZ' }),
    ).rejects.toThrow(/secret-like/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('records a timeout without the request body', async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('The operation was aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    });
    await expect(
      groqProvider({ apiKey: KEY, consent: 'fixture', timeoutMs: 15, fetchImpl: fetchImpl as typeof fetch }).complete(prompt()),
    ).rejects.toThrow(/timed out after 15ms/);
  });
});

describe('sanitizeProviderError', () => {
  it('removes the supplied key and groq-shaped keys', () => {
    const text = sanitizeProviderError(`Groq HTTP 401: bad ${KEY}`, KEY);
    expect(text).not.toContain(KEY);
    expect(text).toContain('[REDACTED]');
  });
});
