import { describe, expect, it, vi } from 'vitest';
import type { BuiltPrompt } from './prompt';
import { groqProvider, groqResponseFormat, sanitizeProviderError } from './groq';
import { OUTPUT_JSON_SCHEMA, outputSchemaForPipeline } from './prompt';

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
    const schema = format.json_schema.schema as {
      additionalProperties: boolean;
      required: string[];
      properties: {
        claims: { items: { required: string[] } };
        recommendedAlternativeId: { type?: string[]; anyOf?: unknown };
      };
    };
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required.slice(0, 3)).toEqual(['schemaVersion', 'recommendedAlternativeId', 'humanDecisionNeeded']);
    expect(schema.properties.claims.items.required).toEqual(expect.arrayContaining(['basis', 'spans']));
    const alternative = schema.properties.recommendedAlternativeId as { type?: string[]; anyOf?: unknown };
    expect(alternative.type).toEqual(['string', 'null']);
    expect(alternative.anyOf).toBeUndefined();
  });

  it('does not require model-authored spans on the v2 schema', () => {
    const format = groqResponseFormat(outputSchemaForPipeline(2));
    const schema = format.json_schema.schema as { properties: { claims: { items: { properties: Record<string, unknown>; required: string[] } } } };
    expect(schema.properties.claims.items.properties.spans).toBeUndefined();
    expect(schema.properties.claims.items.required).not.toContain('spans');
    expect(schema.properties.claims.items.required).toEqual(expect.arrayContaining(['basis', 'citations']));
  });
});

describe('groqProvider', () => {
  it('sends one structured chat completion and returns token counts', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as {
        model: string;
        temperature: number;
        seed: number;
        max_completion_tokens: number;
        reasoning_effort: string;
        include_reasoning: boolean;
        reasoning_format?: string;
        response_format: { type: string };
      };
      expect(init?.headers).toMatchObject({ Authorization: `Bearer ${KEY}` });
      expect(parsed.model).toBe('openai/gpt-oss-20b');
      expect(parsed.temperature).toBe(0);
      expect(parsed.seed).toBe(7);
      expect(parsed.max_completion_tokens).toBe(4096);
      expect(parsed.reasoning_effort).toBe('low');
      expect(parsed.include_reasoning).toBe(false);
      expect(parsed.reasoning_format).toBeUndefined();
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

  it('surfaces a 429 once with a sanitized retry duration', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: `try again in 2.5s ${KEY}`, code: 'rate_limit_exceeded' } }, 429));
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', surfaceRateLimits: true, fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(/Groq HTTP 429 code=rate_limit_exceeded retry_after_ms=2500/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', surfaceRateLimits: true, fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.not.toThrow(new RegExp(KEY));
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

  it('records json_validate_failed without hiding an empty generation', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        error: {
          message: 'Failed to validate JSON. Please adjust your prompt.',
          code: 'json_validate_failed',
          failed_generation: '',
        },
      }, 400),
    );
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(/code=json_validate_failed failed_generation_chars=0/);
  });

  it('records missing required property names and not the generation text', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        error: {
          message: "Generated JSON does not match the expected schema. Error: jsonschema: '' does not validate with /required: missing properties: 'recommendedAlternativeId', 'humanDecisionNeeded', 'schemaVersion'. failed_generation follows",
          code: 'json_validate_failed',
          failed_generation: JSON.stringify({
            summary: `SECRET ${KEY} private generation`,
            claims: [{ id: 'C1', text: 'deploy.env', type: 'state', key: true, citations: ['E6'], confidence: 'high' }],
            uncertainties: ['base is unknown'],
          }),
        },
      }, 400),
    );
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(
      /missing_properties=schemaVersion,recommendedAlternativeId,humanDecisionNeeded/,
    );
    try {
      await groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt());
      throw new Error('expected the provider to reject the response');
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      expect(message).toContain('missing_properties=schemaVersion,recommendedAlternativeId,humanDecisionNeeded');
      expect(message).toContain('claims[0].missing=basis+spans');
      expect(message).not.toContain(KEY);
      expect(message).not.toContain('private generation');
    }
  });

  it('names a schema constraint without storing the field value', async () => {
    const longCitation = 'E6-not-an-id';
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        error: {
          message: 'Generated JSON does not match the expected schema.',
          code: 'json_validate_failed',
          failed_generation: JSON.stringify({
            schemaVersion: 1,
            recommendedAlternativeId: null,
            humanDecisionNeeded: 'a person must choose',
            summary: 'merge is in progress',
            uncertainties: ['one', 'two', 'three', 'four', 'five'],
            claims: [{
              id: 'C1',
              text: 'deploy.env differs',
              type: 'state',
              key: true,
              citations: [longCitation],
              confidence: 'high',
              basis: 'fact',
              spans: [],
              note: 'SECRET private generation',
            }],
          }),
        },
      }, 400),
    );
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(/claims\[0\]\.citations\[0\]\.length=12>8/);
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.toThrow(/claims\[0\]\.extra=note/);
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.not.toThrow(/uncertainties\.count=/);
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.not.toThrow(/private generation/);
    await expect(groqProvider({ apiKey: KEY, consent: 'fixture', fetchImpl: fetchImpl as typeof fetch }).complete(prompt())).rejects.not.toThrow(new RegExp(longCitation));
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

function v2Generation(claim: Record<string, unknown> = {}, root: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    recommendedAlternativeId: null,
    humanDecisionNeeded: 'a person must choose',
    summary: 'merge is in progress',
    uncertainties: ['base is unknown'],
    claims: [{
      id: 'C1',
      text: 'deploy.env differs',
      type: 'state',
      key: true,
      citations: ['E6'],
      confidence: 'high',
      basis: 'fact',
      ...claim,
    }],
    ...root,
  };
}

async function v2SchemaError(generation: unknown, assertRequest?: (body: string) => void): Promise<string> {
  const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
    assertRequest?.(String(init?.body));
    return jsonResponse({
      error: {
        message: `Generated JSON does not match the expected schema. ${KEY}`,
        code: 'json_validate_failed',
        failed_generation: JSON.stringify(generation),
      },
    }, 400);
  });
  try {
    await groqProvider({
      apiKey: KEY,
      consent: 'fixture',
      schema: outputSchemaForPipeline(2),
      fetchImpl: fetchImpl as typeof fetch,
    }).complete(prompt());
    throw new Error('expected the provider to reject the response');
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    expect(message).not.toContain(KEY);
    expect(message).not.toContain('deploy.env differs');
    expect(message).not.toContain('merge is in progress');
    return message;
  }
}

describe('v2 schema diagnostics', () => {
  it('reports missing v2 properties and does not require spans', async () => {
    const withoutClaims = v2Generation();
    delete withoutClaims.claims;
    const missingRoot = await v2SchemaError(withoutClaims);
    expect(missingRoot).toContain('missing_properties=claims');
    expect(missingRoot).not.toContain('spans');

    const claim = v2Generation();
    delete (claim.claims as Array<Record<string, unknown>>)[0]?.basis;
    const missingBasis = await v2SchemaError(claim);
    expect(missingBasis).toContain('claims[0].missing=basis');
    expect(missingBasis).not.toContain('spans');
  });

  it('reports excess citations without citation text or a spans requirement', async () => {
    const message = await v2SchemaError(v2Generation({ citations: ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'ZZZZZZZZ'] }));
    expect(message).toContain('claims[0].citations.count=7>6');
    expect(message).not.toContain('spans');
    expect(message).not.toContain('ZZZZZZZZ');
  });

  it('reports invalid enums without the rejected values or a spans requirement', async () => {
    const message = await v2SchemaError(v2Generation({ type: 'nope', confidence: 'certain' }));
    expect(message).toContain('claims[0].type.enum');
    expect(message).toContain('claims[0].confidence.enum');
    expect(message).not.toContain('nope');
    expect(message).not.toContain('certain');
    expect(message).not.toContain('spans');
  });

  it('reports excessive text length without the text', async () => {
    const message = await v2SchemaError(v2Generation({ text: `Q${KEY}${'Q'.repeat(301)}` }));
    expect(message).toContain(`claims[0].text.length=${301 + KEY.length + 1}>300`);
    expect(message).not.toContain('QQQ');
  });

  it('accepts omitted spans against the v2 schema and reports a model-authored spans field as extra', async () => {
    const omitted = await v2SchemaError(v2Generation(), (body) => {
      const parsed = JSON.parse(body) as { response_format: { json_schema: { schema: { properties: { claims: { items: { properties: Record<string, unknown>; required: string[] } } } } } } };
      const claimSchema = parsed.response_format.json_schema.schema.properties.claims.items;
      expect(claimSchema.properties.spans).toBeUndefined();
      expect(claimSchema.required).not.toContain('spans');
      expect(claimSchema.required).toEqual(expect.arrayContaining(['basis', 'citations']));
    });
    expect(omitted).toContain('schema_gap=none_detected_in_keys');
    expect(omitted).not.toContain('spans');

    const authored = await v2SchemaError(v2Generation({ spans: ['E6 snapshot'] }));
    expect(authored).toContain('claims[0].extra=spans');
    expect(authored).not.toContain('missing=spans');
    expect(authored).not.toContain('snapshot');
  });
});

describe('sanitizeProviderError', () => {
  it('removes the supplied key and groq-shaped keys', () => {
    const text = sanitizeProviderError(`Groq HTTP 401: bad ${KEY}`, KEY);
    expect(text).not.toContain(KEY);
    expect(text).toContain('[REDACTED]');
  });
});
