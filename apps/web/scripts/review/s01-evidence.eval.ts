/**
 * S01 evidence record. No model call.
 *
 *   pnpm --filter @latchops/web exec vitest run --config vitest.review.config.ts scripts/review/s01-evidence.eval.ts
 *
 * A live score still comes from the existing harness, and only when that
 * harness is asked to run:
 *   REVIEW_EVAL_LLM=1 REVIEW_EVAL_SCENARIOS=S01 REVIEW_EVAL_SKIP_DETERMINISTIC=1 REVIEW_EVAL_SKIP_BASELINE_LLM=1 pnpm --filter @latchops/web review:eval
 * This file does not start that call. It does not read or send an Anthropic key.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildS01EvidenceRecord, renderS01RecordMarkdown, type LiveModelRecord } from '@/lib/review/s01-record';

const OUT = join(process.cwd(), '..', '..', 'docs', 'submission', 'results');

function envValue(name: string): string {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;
  try {
    const line = readFileSync('.env', 'utf8')
      .split(/\r?\n/)
      .find((entry) => entry.startsWith(`${name}=`));
    return line?.slice(name.length + 1).trim() ?? '';
  } catch {
    return '';
  }
}

function isSet(name: string): boolean {
  const value = envValue(name);
  return value.length > 0 && !value.startsWith('<');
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
  const ollama = await ollamaReachable();
  const reasons = [
    ollama
      ? 'Ollama responded, but this record does not call it. Set REVIEW_EVAL_LLM=1 and run the existing review:eval harness for a live score.'
      : 'Ollama at REVIEW_OLLAMA_URL or http://127.0.0.1:11434 did not accept a connection.',
    isSet('GROQ_API_KEY') || isSet('OPENROUTER_API_KEY')
      ? 'A hosted key is set, but this explanation path has no Groq or OpenRouter client.'
      : 'GROQ_API_KEY and OPENROUTER_API_KEY are unset.',
  ];
  if (isSet('ANTHROPIC_API_KEY')) {
    reasons.push('An Anthropic key is configured and was not sent. This path has no LangChain or LangGraph workflow.');
  }
  return { status: 'blocked', reason: reasons.join(' ') };
}

it('writes the S01 evidence record without calling a model', async () => {
  const record = buildS01EvidenceRecord(await liveRecord());
  expect(record.groundTruth.compared.every((row) => row.agrees)).toBe(true);
  expect(record.deterministicDraft.status).toBe('accepted');
  expect(record.liveModel.status).toBe('blocked');
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'eval-s01-evidence.json'), JSON.stringify(record, null, 2), 'utf8');
  writeFileSync(join(OUT, 'EVAL_S01_EVIDENCE.md'), renderS01RecordMarkdown(record), 'utf8');
});
