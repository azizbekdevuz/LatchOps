/**
 * Direct and RAG explanations for the scenarios that have their own conflict evidence.
 *
 *   cd apps/web
 *   npx vitest run --config vitest.review.config.ts scripts/review/batch-explanations.eval.ts
 *
 * GROQ_API_KEY is read from the process environment, or from apps/web/.env when this
 * process is started in that directory. The key is not written to the report.
 * A normal run calls only scenario/mode pairs that have never been attempted.
 * Set REVIEW_EVAL_RETRY=1 to retry failed or rejected pairs after those first attempts.
 * An accepted call is never sent again. Control scenarios and repeated conflict
 * snapshots are listed and not sent.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  buildReport,
  callSucceeded,
  mergeCalls,
  pendingModes,
  reconcileBatch,
  scheduleExplanationCalls,
  renderBatchMarkdown,
  type BatchReport,
  type ScenarioBatchEntry,
} from '@/lib/review/batch-eval';
import { compareExplanationModes, type ModeCallRecord } from '@/lib/review/compare-modes';
import { buildEvidence } from '@/lib/review/evidence';
import { groqProvider } from '@/lib/review/groq';
import { KNOWLEDGE_BASE } from '@/lib/review/knowledge';
import { captureState, createReviewWorkspace, materializeRepo } from '@/lib/review/isolated';
import { detectSecrets, redactText } from '@/lib/review/redact';
import { getScenario } from '@/lib/review/scenarios';

const OUT = join(process.cwd(), '..', '..', 'docs', 'submission', 'results');
const BATCH_JSON = 'eval-batch-explanations.json';
const BATCH_MD = 'EVAL_BATCH_EXPLANATIONS.md';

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

function loadEntries(): { entries: ScenarioBatchEntry[]; seededFrom: string | null; rateLimitStop: boolean } {
  try {
    const saved = JSON.parse(readFileSync(join(OUT, BATCH_JSON), 'utf8')) as Partial<BatchReport>;
    return {
      entries: reconcileBatch(saved.scenarios),
      seededFrom: saved.seededFrom ?? null,
      rateLimitStop: false,
    };
  } catch {
    return { entries: reconcileBatch(undefined), seededFrom: null, rateLimitStop: false };
  }
}

function seedVerifiedS01(entries: ScenarioBatchEntry[], seededFrom: string | null): string | null {
  const target = entries.find((entry) => entry.id === 'S01');
  if (!target || pendingModes(target.calls).length === 0) return seededFrom;
  let calls: ModeCallRecord[] = [];
  try {
    const saved = JSON.parse(readFileSync(join(OUT, 'eval-s01-evidence.json'), 'utf8')) as { liveModel?: { calls?: ModeCallRecord[] } };
    calls = saved.liveModel?.calls ?? [];
  } catch {
    return seededFrom;
  }
  const verified = calls.filter((call) => callSucceeded(call));
  const before = target.calls.filter((call) => callSucceeded(call)).length;
  target.calls = mergeCalls(target.calls, verified);
  if (target.calls.filter((call) => callSucceeded(call)).length === before) return seededFrom;
  target.attempts.push({ attemptedAt: 'seeded-from-eval-s01-evidence', calls: verified });
  return 'docs/submission/results/eval-s01-evidence.json';
}

function persist(entries: ScenarioBatchEntry[], seededFrom: string | null, model: string | null, rateLimitStop: boolean, retryEnabled: boolean): BatchReport {
  const report = buildReport({
    entries,
    generatedAt: new Date().toISOString(),
    model,
    seededFrom,
    rateLimitStop,
    retryEnabled,
  });
  const json = redactText(JSON.stringify(report, null, 2)).text;
  const markdown = redactText(renderBatchMarkdown(report)).text;
  if (detectSecrets(json).length > 0 || detectSecrets(markdown).length > 0) {
    throw new Error('Refusing to write the batch report because secret-like values remain after redaction.');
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

function rateLimited(call: ModeCallRecord): boolean {
  return /Groq HTTP 429|code=rate_limit/.test(call.error ?? '');
}

async function executeBatch(apiKey: string): Promise<BatchReport> {
  const loaded = loadEntries();
  const entries = loaded.entries;
  const retryEnabled = process.env.REVIEW_EVAL_RETRY === '1';
  let seededFrom = seedVerifiedS01(entries, loaded.seededFrom);
  let rateLimitStop = false;
  const seededModel = entries.flatMap((entry) => entry.calls).find((call) => call.model)?.model ?? null;
  if (!apiKey) return persist(entries, seededFrom, seededModel, false, retryEnabled);

  // These repositories are the built-in scenario fixtures, not a user checkout.
  const provider = groqProvider({ apiKey, consent: 'fixture' });
  for (const step of scheduleExplanationCalls(entries, { retry: retryEnabled })) {
    if (rateLimitStop) break;
    const entry = entries.find((item) => item.id === step.id);
    if (!entry) continue;
    let incoming: ModeCallRecord[];
    try {
      const captured = await captureScenario(entry.id);
      incoming = await compareExplanationModes({
        items: captured.items,
        knowledge: KNOWLEDGE_BASE,
        plan: captured.plan,
        signals: captured.signals,
        provider,
        modes: step.modes,
      });
      entry.captureError = null;
    } catch (error) {
      entry.captureError = redactText(error instanceof Error ? error.message : 'scenario capture failed').text.slice(0, 500);
      persist(entries, seededFrom, provider.model, rateLimitStop, retryEnabled);
      continue;
    }
    entry.attempts.push({ attemptedAt: new Date().toISOString(), calls: incoming });
    entry.calls = mergeCalls(entry.calls, incoming);
    if (incoming.some(rateLimited)) rateLimitStop = true;
    persist(entries, seededFrom, provider.model, rateLimitStop, retryEnabled);
  }
  return persist(entries, seededFrom, provider.model, rateLimitStop, retryEnabled);
}

it('writes the direct and RAG explanation batch without inventing scenario results', async () => {
  const report = await executeBatch(readSecret('GROQ_API_KEY'));
  expect(report.coverage.scenarios).toBe(21);
  expect(report.coverage.evaluable).toBe(11);
  expect(report.coverage.deterministicControls).toBe(8);
  expect(report.coverage.duplicateEvidence).toBe(2);
  expect(report.scenarios.find((entry) => entry.id === 'S14')?.calls).toEqual([]);
  expect(report.scenarios.find((entry) => entry.id === 'S02')?.calls).toEqual([]);
  for (const entry of report.scenarios) {
    for (const call of entry.calls) {
      if (call.validationStatus !== 'accepted') continue;
      expect(call.rawOutput).toBeTruthy();
      expect(call.error).toBeNull();
      expect(call.countsAsModelEvaluation).toBe(true);
      expect(call.provider).toBe('groq');
    }
  }
  if (!readSecret('GROQ_API_KEY')) {
    expect(report.coverage.complete).toBe(false);
    expect(report.targets.applicable).toBe(false);
    expect(report.targets.acceptedMet).toBe(false);
    expect(report.targets.unsupportedKeyMet).toBe(false);
  }
  const written = readFileSync(join(OUT, BATCH_JSON), 'utf8');
  expect(written).not.toMatch(/gsk_[A-Za-z0-9]{20,}/);
  expect(detectSecrets(written)).toEqual([]);
}, 4_500_000);
