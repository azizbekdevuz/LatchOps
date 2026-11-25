/**
 * S01 direct-versus-RAG record.
 *
 *   pnpm --filter @latchops/web exec vitest run --config vitest.review.config.ts scripts/review/s01-evidence.eval.ts
 *
 * When Ollama answers at REVIEW_OLLAMA_URL (default http://127.0.0.1:11434), this runs
 * direct and RAG through ollamaProvider with the shared sampling settings.
 * It does not read or send an Anthropic key, and it has no Groq or OpenRouter client.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { expect, it } from 'vitest';
import { builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { compareExplanationModes } from '@/lib/review/compare-modes';
import { buildEvidence } from '@/lib/review/evidence';
import { KNOWLEDGE_BASE } from '@/lib/review/knowledge';
import { ollamaProvider } from '@/lib/review/llm';
import { buildS01EvidenceRecord, renderS01RecordMarkdown, type LiveModelRecord } from '@/lib/review/s01-record';

const OUT = join(process.cwd(), '..', '..', 'docs', 'submission', 'results');

function isSet(name: string): boolean {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess && !fromProcess.startsWith('<')) return true;
  try {
    return readFileSync('.env', 'utf8')
      .split(/\r?\n/)
      .some((entry) => {
        if (!entry.startsWith(`${name}=`)) return false;
        const value = entry.slice(name.length + 1).trim();
        return value.length > 0 && !value.startsWith('<');
      });
  } catch {
    return false;
  }
}

async function ollamaReachable(): Promise<boolean> {
  const url = (process.env.REVIEW_OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch(`${url}/api/tags`, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function liveRecord(): Promise<LiveModelRecord> {
  const ollamaUp = await ollamaReachable();
  const hosted = isSet('GROQ_API_KEY') || isSet('OPENROUTER_API_KEY');
  if (!ollamaUp) {
    const reasons = [
      'Ollama at REVIEW_OLLAMA_URL or http://127.0.0.1:11434 did not accept a connection.',
      hosted
        ? 'A Groq or OpenRouter key is set, but this path has no client for it. The supported live provider is the existing Ollama provider.'
        : 'GROQ_API_KEY and OPENROUTER_API_KEY are unset.',
    ];
    if (isSet('ANTHROPIC_API_KEY')) {
      reasons.push('An Anthropic key is configured and was not sent. This path has no LangChain or LangGraph workflow.');
    }
    return { status: 'blocked', countsAsModelEvaluation: false, reason: reasons.join(' ') };
  }
  const provider = ollamaProvider();
  const snapshot = builtInBrokenSnapshot();
  const signals = computeRepoSignals(snapshot);
  const plan = generateRecoveryPlan({ snapshot, signals });
  const items = buildEvidence({ snapshot, signals, plan }).evidence.items;
  const calls = await compareExplanationModes({ items, knowledge: KNOWLEDGE_BASE, plan, signals, provider });
  const failed = calls.some((call) => call.error);
  return {
    status: failed ? 'blocked' : 'evaluated',
    countsAsModelEvaluation: !failed && calls.every((call) => call.countsAsModelEvaluation),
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
    expect(record.liveModel.provider).not.toBe('fixture');
    expect(record.liveModel.calls).toHaveLength(2);
  } else {
    expect(record.liveModel.countsAsModelEvaluation).toBe(false);
    expect(record.liveModel.reason).toMatch(/Ollama|GROQ_API_KEY/);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'eval-s01-evidence.json'), JSON.stringify(record, null, 2), 'utf8');
  writeFileSync(join(OUT, 'EVAL_S01_EVIDENCE.md'), renderS01RecordMarkdown(record), 'utf8');
}, 1_200_000);
