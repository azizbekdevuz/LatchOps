/**
 * Pipeline v2 direct-versus-RAG evaluation.
 *
 *   cd apps/web
 *   npx vitest run --config vitest.review.config.ts scripts/review/batch-explanations-v2.eval.ts
 *
 * Writes eval-batch-v2.json and EVAL_BATCH_V2.md. It does not open or replace
 * the frozen v1 22-call baseline. Non-429 failures are not retried. A 429 is
 * saved as the first attempt, then the run waits and may request that pair
 * again as a separate attempt. That later success is not a first-pass success.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildReport, reconcileBatch, type BatchReport, type ScenarioBatchEntry } from '@/lib/review/batch-eval';
import { compareExplanationModes } from '@/lib/review/compare-modes';
import { buildEvidence } from '@/lib/review/evidence';
import { groqProvider } from '@/lib/review/groq';
import { KNOWLEDGE_BASE } from '@/lib/review/knowledge';
import { captureState, createReviewWorkspace, materializeRepo } from '@/lib/review/isolated';
import { outputSchemaForPipeline } from '@/lib/review/prompt';
import { detectSecrets, redactText } from '@/lib/review/redact';
import { parseV2Checkpoint, summarizeV2Calls } from '@/lib/review/resolve-spans';
import { describeV2Run, runV2RateLimitedBatch } from '@/lib/review/v2-eval-run';
import { getScenario } from '@/lib/review/scenarios';

const OUT = join(process.cwd(), '..', '..', 'docs', 'submission', 'results');
const BATCH_JSON = 'eval-batch-v2.json';
const BATCH_MD = 'EVAL_BATCH_V2.md';
const FROZEN_V1 = ['eval-batch-explanations.json', 'EVAL_BATCH_22CALLS.json', 'EVAL_BATCH_22CALLS.md', 'EVAL_LLM_GROQ_22.md', 'EVAL_BATCH_FIRST_PASS.json', 'EVAL_BATCH_16CALLS.json'];

function readSecret(name: string): string {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess && !fromProcess.startsWith('<')) return fromProcess;
  try {
    const line = readFileSync('.env', 'utf8')
      .split(/\r?\n/)
      .find((entry) => entry.startsWith(`${name}=`));
    const value = line?.slice(name.length + 1).trim() ?? '';
    if (!value || value.startsWith('<')) return '';
    return value;
  } catch {
    return '';
  }
}

function loadCheckpoint(): { entries: ScenarioBatchEntry[]; resumeAt: string | null } {
  const path = join(OUT, BATCH_JSON);
  if (!existsSync(path)) return { entries: reconcileBatch(undefined), resumeAt: null };
  const raw = readFileSync(path, 'utf8');
  const saved = parseV2Checkpoint(raw);
  let resumeAt: string | null = null;
  const parsed = JSON.parse(raw) as { rateLimitPause?: { resumeAt?: unknown } };
  if (typeof parsed.rateLimitPause?.resumeAt === 'string') resumeAt = parsed.rateLimitPause.resumeAt;
  return { entries: reconcileBatch(saved?.scenarios as ScenarioBatchEntry[]), resumeAt };
}

function persist(entries: ScenarioBatchEntry[], model: string | null, rateLimitStop: boolean, pause: { resumeAt: string } | null = null, statusLine = ''): BatchReport {
  const report = buildReport({
    entries,
    generatedAt: new Date().toISOString(),
    model,
    seededFrom: null,
    rateLimitStop,
    retryEnabled: false,
  });
  const calls = entries.filter((entry) => entry.disposition === 'evaluable').flatMap((entry) => entry.calls);
  const outcomes = summarizeV2Calls(calls);
  const body = { ...report, pipelineVersion: 2, outcomes, rateLimitPause: pause };
  const rate = (value: number | null) => (value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`);
  const json = redactText(JSON.stringify(body, null, 2)).text;
  const markdown = redactText([
    '# Explanation batch v2 (generated)',
    '',
    'Pipeline v2. Automatic 429 recovery is enabled. Other failure retries stay disabled. A request after HTTP 429 is a separate attempt, not a new first attempt. This file is not the frozen v1 baseline.',
    '',
    `First-attempt target: accepted ${report.firstPass.accepted}/${report.firstPass.attempted} (${rate(report.firstPass.acceptanceRate)}). Target at least ${rate(report.targets.acceptedAtLeast)}. Met: ${report.targets.acceptedMet ? 'yes' : 'no'}. Unsupported key claims ${report.firstPass.unsupportedKeyClaims}/${report.firstPass.keyClaimsOnValidOutput} (${rate(report.firstPass.unsupportedKeyRate)}). Target at most ${rate(report.targets.unsupportedKeyAtMost)}. Met: ${report.targets.unsupportedKeyMet ? 'yes' : 'no'}.`,
    `Latest outcome: calls ${outcomes.attempted} = accepted ${outcomes.accepted} + schema failures ${outcomes.schemaFailures} + provider failures ${outcomes.providerFailures} + validation rejections ${outcomes.validationRejections}. Unsupported key claims ${outcomes.unsupportedKeyClaims} = format ${outcomes.formatKeyClaims} + missing or ambiguous evidence ${outcomes.missingEvidenceKeyClaims} + substantive grounding ${outcomes.substantiveKeyClaims}. This latest outcome is operational. A 429 recovery is not a new first attempt.`,
    statusLine,
    '',
  ].join('\n')).text;
  if (detectSecrets(json).length > 0 || detectSecrets(markdown).length > 0) {
    throw new Error('Refusing to write the v2 batch report because secret-like values remain after redaction.');
  }
  for (const name of FROZEN_V1) {
    if (name === BATCH_JSON || name === BATCH_MD) throw new Error(`v2 runner refused to write ${name}`);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, BATCH_JSON), json, 'utf8');
  writeFileSync(join(OUT, BATCH_MD), markdown, 'utf8');
  return report;
}

async function captureScenario(id: string) {
  const scenario = getScenario(id);
  if (!scenario) throw new Error(`Unknown scenario ${id}`);
  const workspace = createReviewWorkspace();
  try {
    await materializeRepo(workspace, scenario.repo);
    const state = await captureState(workspace);
    const built = buildEvidence(state);
    return { items: built.evidence.items, plan: state.plan, signals: state.signals };
  } finally {
    await workspace.dispose();
  }
}

async function executeBatch(apiKey: string): Promise<BatchReport> {
  const loaded = loadCheckpoint();
  const entries = loaded.entries;
  const seededModel = entries.flatMap((entry) => entry.calls).find((call) => call.model)?.model ?? null;
  if (!apiKey) return persist(entries, seededModel, false, null);
  const provider = groqProvider({ apiKey, consent: 'fixture', schema: outputSchemaForPipeline(2), surfaceRateLimits: true });
  let rateLimitStop = false;
  const done = await runV2RateLimitedBatch({
    entries,
    resumeAt: loaded.resumeAt,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    persist: (current, pause) => {
      persist(current, provider.model, rateLimitStop, pause);
    },
    runMode: async (id, mode) => {
      const captured = await captureScenario(id);
      const incoming = await compareExplanationModes({
        items: captured.items,
        knowledge: KNOWLEDGE_BASE,
        plan: captured.plan,
        signals: captured.signals,
        provider,
        modes: [mode],
        pipeline: 2,
      });
      const call = incoming[0];
      if (!call) throw new Error(`v2 runner received no result for ${id} ${mode}`);
      if (/Groq HTTP 429|code=rate_limit/.test(call.error ?? '')) rateLimitStop = true;
      return call;
    },
  });
  return persist(
    entries,
    provider.model,
    done.stopped === 'recovery-exhausted' || done.stopped === 'time-budget',
    done.resumeAt === null ? null : { resumeAt: done.resumeAt },
    describeV2Run(done),
  );
}

it('writes the v2 batch without touching the frozen v1 baseline', async () => {
  const before = readFileSync(join(OUT, 'EVAL_BATCH_22CALLS.json'), 'utf8');
  const report = await executeBatch(readSecret('GROQ_API_KEY'));
  expect(report.retryEnabled).toBe(false);
  expect(readFileSync(join(OUT, 'EVAL_BATCH_22CALLS.json'), 'utf8')).toBe(before);
  const written = readFileSync(join(OUT, BATCH_JSON), 'utf8');
  expect(written).toContain('"pipelineVersion": 2');
  expect(written).not.toMatch(/gsk_[A-Za-z0-9]{20,}/);
  expect(detectSecrets(written)).toEqual([]);
  expect(FROZEN_V1).not.toContain(BATCH_JSON);
}, 4_500_000);
