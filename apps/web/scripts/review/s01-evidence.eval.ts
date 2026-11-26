/**
 * S01 direct-versus-RAG record against Groq when GROQ_API_KEY is set.
 *
 *   pnpm --filter @latchops/web exec vitest run --config vitest.review.config.ts scripts/review/s01-evidence.eval.ts
 *
 * The key is read into memory for the request and is not written to the artifact.
 * An Anthropic key is never sent. A fixture draft is not a model score.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { expect, it } from 'vitest';
import { DEMO_REPO_ROOT, builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { compareExplanationModes } from '@/lib/review/compare-modes';
import { buildEvidence } from '@/lib/review/evidence';
import { GROQ_CONFIGURATION, groqProvider } from '@/lib/review/groq';
import { KNOWLEDGE_BASE } from '@/lib/review/knowledge';
import { detectSecrets, redactText } from '@/lib/review/redact';
import { buildS01EvidenceRecord, renderS01RecordMarkdown, type LiveModelRecord } from '@/lib/review/s01-record';

const OUT = join(process.cwd(), '..', '..', 'docs', 'submission', 'results');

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

async function liveRecord(): Promise<LiveModelRecord> {
  const apiKey = readSecret('GROQ_API_KEY');
  if (!apiKey) {
    return { status: 'blocked', countsAsModelEvaluation: false, reason: GROQ_CONFIGURATION };
  }
  const snapshot = builtInBrokenSnapshot();
  if (snapshot.repoRoot !== DEMO_REPO_ROOT) {
    return {
      status: 'blocked',
      countsAsModelEvaluation: false,
      reason: 'Refusing to send a non-fixture repository to Groq. Record consent in the review service and pass consent: "granted".',
    };
  }
  const provider = groqProvider({ apiKey, consent: 'fixture' });
  const signals = computeRepoSignals(snapshot);
  const plan = generateRecoveryPlan({ snapshot, signals });
  const items = buildEvidence({ snapshot, signals, plan }).evidence.items;
  const calls = await compareExplanationModes({ items, knowledge: KNOWLEDGE_BASE, plan, signals, provider });
  const failed = calls.some((call) => call.error || !call.rawOutput);
  return {
    status: failed ? 'blocked' : 'evaluated',
    countsAsModelEvaluation: !failed && calls.every((call) => call.countsAsModelEvaluation && call.provider === 'groq'),
    provider: provider.id,
    model: provider.model,
    settings: calls[0]?.settings,
    calls,
    reason: failed ? calls.map((call) => call.error).filter(Boolean).join(' ') : undefined,
  };
}

it('writes the S01 direct-versus-RAG record', async () => {
  const record = buildS01EvidenceRecord(await liveRecord());
  expect(record.groundTruth.compared.every((row) => row.agrees)).toBe(true);
  expect(record.deterministicDraft.countsAsModelEvaluation).toBe(false);
  expect(record.retrieval.directFactsOutsideContext).toEqual([]);
  expect(record.retrieval.ragFactsOutsideContext).toEqual([]);
  expect(record.retrieval.crowding.unpinnedRetrievesRelevant).toBe(false);
  if (record.liveModel.status === 'evaluated') {
    expect(record.liveModel.countsAsModelEvaluation).toBe(true);
    expect(record.liveModel.provider).toBe('groq');
    expect(record.liveModel.calls?.every((call) => call.provider === 'groq' && call.countsAsModelEvaluation)).toBe(true);
    expect(record.liveModel.calls).toHaveLength(2);
  } else if (!record.liveModel.calls?.length) {
    expect(record.liveModel.countsAsModelEvaluation).toBe(false);
    expect(record.liveModel.reason).toMatch(/GROQ_API_KEY/);
  } else {
    expect(record.liveModel.status).toBe('blocked');
    expect(record.liveModel.countsAsModelEvaluation).toBe(false);
    expect(record.liveModel.provider).toBe('groq');
    expect(record.liveModel.calls).toHaveLength(2);
    expect(record.liveModel.reason).toBeTruthy();
    expect(record.liveModel.reason).not.toMatch(/GROQ_API_KEY/);
    expect(record.liveModel.reason).not.toMatch(/gsk_[A-Za-z0-9]{20,}/);
  }
  const json = redactText(JSON.stringify(record, null, 2)).text;
  const markdown = redactText(renderS01RecordMarkdown(record)).text;
  expect(detectSecrets(json)).toEqual([]);
  expect(detectSecrets(markdown)).toEqual([]);
  expect(json).not.toMatch(/gsk_[A-Za-z0-9]{20,}/);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'eval-s01-evidence.json'), json, 'utf8');
  writeFileSync(join(OUT, 'EVAL_S01_EVIDENCE.md'), markdown, 'utf8');
}, 1_200_000);
