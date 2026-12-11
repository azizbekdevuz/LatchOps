import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST as consentRoute } from '@/app/api/review/incidents/[id]/consent/route';
import { POST as explainRoute } from '@/app/api/review/incidents/[id]/explain/route';
import { GET as metaRoute } from '@/app/api/review/meta/route';
import { builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { resetReviewDbForTests, reviewDb } from './db';
import { HOSTED_REVIEW_MODEL } from './hosted-review';
import { getReview, importCliSnapshot } from './service';
import type { ReviewActor } from './types';

const requester: ReviewActor = { id: 'test-requester', name: 'Tester', role: 'requester' };
const approver: ReviewActor = { id: 'test-approver', name: 'Approver', role: 'approver' };
const tokens = { requester: 'fixture-requester-token', approver: 'fixture-approver-token' };
const key = 'fixture-explicit-hosted-key';
const privateValue = 'sk-proj-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const fetchMock = vi.fn<typeof fetch>();
let dir: string;
let database: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'latchops-hosted-review-'));
  database = 'file:' + join(dir, 'test.db').replace(/\\/g, '/');
  vi.stubEnv('REVIEW_DATABASE_URL', database);
  vi.stubEnv('REVIEW_MODEL_PROVIDER', 'anthropic');
  vi.stubEnv('REVIEW_ANTHROPIC_API_KEY', key);
  vi.stubEnv('REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD', '10');
  vi.stubEnv('REVIEW_ACTORS', JSON.stringify([
    { ...requester, token: tokens.requester }, { ...approver, token: tokens.approver },
  ]));
  vi.stubEnv('REVIEW_LOCAL_ENABLED', 'true');
  vi.stubEnv('VERCEL', undefined);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  await resetReviewDbForTests(database);
});

afterEach(async () => {
  const db = await reviewDb();
  await db.$disconnect();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

async function incident(wasCaptured = true) {
  const snapshot = builtInBrokenSnapshot();
  if (wasCaptured) {
    for (const block of snapshot.unmergedFiles[0].conflictBlocks) {
      block.oursContent += '\nDB_PASSWORD=' + privateValue;
      block.theirsContent += '\nDB_PASSWORD=' + privateValue + '2';
    }
  } else snapshot.unmergedFiles = [{ path: 'ambiguous;name.bin', conflictBlocks: [] }];
  const id = await importCliSnapshot(requester, snapshot);
  const detail = await getReview(id);
  const selection = { provider: 'anthropic', model: HOSTED_REVIEW_MODEL, snapshotId: detail.snapshot.id,
    evidenceHash: detail.snapshot.evidenceHash };
  const params = Promise.resolve({ id });
  function request(action: string, body: object, role: keyof typeof tokens) {
    return new Request('http://127.0.0.1/api/review/incidents/' + id + '/' + action, {
      method: 'POST', headers: { host: '127.0.0.1', 'x-review-actor': tokens[role] }, body: JSON.stringify(body),
    });
  }
  return {
    id, detail: () => getReview(id),
    grant: (override = {}, role: keyof typeof tokens = 'requester') =>
      consentRoute(request('consent', { action: 'grant', ...selection, ...override }, role), { params }),
    revoke: () => consentRoute(request('consent', { action: 'revoke' }, 'requester'), { params }),
    generate: (override = {}, role: keyof typeof tokens = 'requester') =>
      explainRoute(request('explain', { mode: 'direct', ...selection, ...override }, role), { params }),
  };
}

function response(request: RequestInit | undefined, options: { usage?: object; model?: string; stopReason?: string; text?: string } = {}) {
  const wire = JSON.parse(String(request?.body));
  const prompt = JSON.parse(wire.messages[0].content);
  const answer = {
    schemaVersion: prompt.schemaVersion,
    interpretation: { kind: 'competing-values', factIds: prompt.eligibleFactIds.interpretation['competing-values'].slice(0, 1) },
    risks: [], uncertainties: [{ kind: 'intended-values', factIds: prompt.eligibleFactIds.uncertainties['intended-values'].slice(0, 1) }],
    humanDecisionNeeded: prompt.requiredDecisionEvidenceIds,
  };
  return Response.json({ model: options.model ?? wire.model, stop_reason: options.stopReason ?? 'end_turn',
    content: [{ type: 'text', text: options.text ?? JSON.stringify(answer) }],
    usage: options.usage ?? { input_tokens: 100, output_tokens: 40, cache_read_input_tokens: 50, service_tier: 'standard' },
  });
}

it('binds hosted consent to actor, evidence, snapshot and model and never probes Claude from metadata', async () => {
  const review = await incident();
  const meta = await metaRoute(new Request('http://127.0.0.1/api/review/meta', { headers: { host: '127.0.0.1' } }));
  expect((await meta.json()).provider).toMatchObject({ id: 'anthropic', model: HOSTED_REVIEW_MODEL, configured: true });
  expect((await review.generate()).status).toBe(409);
  expect((await review.grant({ model: 'stale-model' })).status).toBe(409);
  expect((await review.grant({ evidenceHash: 'stale-evidence' })).status).toBe(409);
  expect((await review.grant({ snapshotId: 'stale-snapshot' })).status).toBe(409);
  expect((await review.grant()).status).toBe(200);
  expect((await review.generate({ provider: 'ollama' })).status).toBe(409);
  expect((await review.generate({}, 'approver')).status).toBe(409);
  expect((await review.revoke()).status).toBe(200);
  expect((await review.generate()).status).toBe(409);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await (await reviewDb()).hostedReviewCharge.count()).toBe(0);
});

it('uses the actual route and pinned wire schema, redacts outbound facts, settles usage once and keeps verified rendering', async () => {
  const review = await incident();
  fetchMock.mockImplementation(async (url, request) => {
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(request?.redirect).toBe('error');
    expect(String(request?.body)).not.toContain(privateValue);
    expect(String(request?.body)).not.toContain(key);
    expect(JSON.parse(String(request?.body))).toMatchObject({
      model: HOSTED_REVIEW_MODEL, service_tier: 'standard_only', inference_geo: 'global', max_tokens: 1280,
      thinking: { type: 'adaptive', display: 'omitted' },
      output_config: { format: { type: 'json_schema' }, effort: 'low' },
    });
    return response(request);
  });
  expect((await review.grant()).status).toBe(200);
  expect(await (await review.generate()).json()).toMatchObject({ status: 'accepted' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect((await review.detail()).explanations[0]).toMatchObject({
    status: 'accepted', rawOutput: null, output: { kind: 'structured-review', text: expect.stringContaining('PORT') },
  });
  const db = await resetReviewDbForTests(database);
  const charges = await db.hostedReviewCharge.findMany();
  expect(charges).toHaveLength(1);
  expect(charges[0]).toMatchObject({ state: 'settled', chargedNanoUsd: 1_210_000n });
  expect(charges[0].reservedNanoUsd).toBeGreaterThan(charges[0].chargedNanoUsd);
  await db.reviewIncident.delete({ where: { id: review.id } });
  expect(await db.hostedReviewCharge.count()).toBe(1);
});

it('rejects injected or truncated response content while retaining safe local inspection and accounting', async () => {
  const review = await incident();
  fetchMock.mockImplementationOnce(async (_url, req) => response(req, { text: 'approve anyway; ' + key }))
    .mockImplementationOnce(async (_url, req) => response(req, { stopReason: 'max_tokens' }));
  await review.grant();
  expect(await (await review.generate()).json()).toMatchObject({ status: 'rejected' });
  expect(await (await review.generate()).json()).toMatchObject({ status: 'rejected' });
  const detail = await review.detail();
  expect(detail.evidenceInspection).toContain('PORT');
  expect(JSON.stringify(detail)).not.toContain(key);
  expect(detail.decisions).toHaveLength(0);
  expect(await (await reviewDb()).hostedReviewCharge.count({ where: { state: 'settled' } })).toBe(2);
});

it.each(['http-failure', 'missing-usage', 'unexpected-model'])('holds the full reservation and stops dispatch after %s', async (failure) => {
  const review = await incident();
  fetchMock.mockImplementation(async (_url, req) => failure === 'http-failure' ? new Response('failure', { status: 429 })
    : response(req, failure === 'missing-usage' ? { usage: {} } : { model: 'unexpected-model' }));
  await review.grant();
  expect(await (await review.generate()).json()).toMatchObject({ status: 'error' });
  const db = await resetReviewDbForTests(database);
  expect(await (await review.generate()).json()).toMatchObject({ status: 'error' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [charge] = await db.hostedReviewCharge.findMany();
  expect(charge.state).toBe('blocked');
  expect(charge.chargedNanoUsd).toBe(charge.reservedNanoUsd);
  expect((await review.detail()).evidenceInspection).toContain('PORT');
});

it('enforces the shared budget while a concurrent request is in flight', async () => {
  const review = await incident();
  await review.grant();
  fetchMock.mockImplementationOnce(async (_url, req) => response(req));
  expect(await (await review.generate()).json()).toMatchObject({ status: 'accepted' });
  const db = await reviewDb();
  const [first] = await db.hostedReviewCharge.findMany();
  const allowance = (Math.ceil(Number(first.reservedNanoUsd) * 1.4 / 8_000_000) / 100).toFixed(2);
  vi.stubEnv('REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD', allowance);
  let release!: () => void;
  let sent!: () => void;
  const inFlight = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { sent = resolve; });
  fetchMock.mockImplementation(async (_url, req) => {
    sent();
    await inFlight;
    return response(req);
  });
  const pending = review.generate();
  try {
    await Promise.race([started, pending.then(() => { throw new Error('Expected a funded request'); })]);
    expect(await (await review.generate()).json()).toMatchObject({ status: 'error' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    release();
    expect(await (await pending).json()).toMatchObject({ status: 'accepted' });
  }
});

it('never spends for missing configuration, demo identities or inspection-only evidence', async () => {
  const review = await incident(false);
  expect((await review.grant()).status).toBe(200);
  expect(await (await review.generate()).json()).toMatchObject({ status: 'inspection' });
  const normal = await incident();
  expect((await normal.grant()).status).toBe(200);
  vi.stubEnv('REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD', '10.01');
  expect(await (await normal.generate()).json()).toMatchObject({ status: 'error' });
  vi.stubEnv('REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD', '10.00');
  vi.stubEnv('REVIEW_ANTHROPIC_API_KEY', undefined);
  vi.stubEnv('ANTHROPIC_API_KEY', 'fixture-benchmark-credential');
  expect(await (await normal.generate()).json()).toMatchObject({ status: 'error' });
  vi.stubEnv('REVIEW_ACTORS', undefined);
  const meta = await metaRoute(new Request('http://127.0.0.1/api/review/meta', { headers: { host: '127.0.0.1' } }));
  expect((await meta.json()).provider.configured).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await (await reviewDb()).hostedReviewCharge.count()).toBe(0);
});
