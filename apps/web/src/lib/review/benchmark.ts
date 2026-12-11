import { emptyBatch, type ScenarioBatchEntry } from './batch-eval';
import type { ModeCallRecord } from './compare-modes';
import type { PromptVariant } from './prompt';
import { REVIEW_SCENARIOS } from './scenarios';

export const SMOKE_SCENARIO_IDS = ['S03', 'S07', 'S09', 'S10'] as const;

export const FROZEN_RESULT_NAMES = [
  'eval-batch-explanations.json',
  'eval-batch-v2.json',
  'EVAL_BATCH_V2.md',
  'EVAL_BATCH_22CALLS.json',
  'EVAL_BATCH_22CALLS.md',
  'EVAL_BATCH_16CALLS.json',
  'EVAL_BATCH_16CALLS.md',
  'EVAL_BATCH_FIRST_PASS.json',
  'EVAL_BATCH_FIRST_PASS.md',
  'EVAL_LLM_GROQ_22.md',
  'EVAL_V2_FACTUAL_AUDIT.md',
  'EVAL_BATCH_EXPLANATIONS.md',
];

export type BenchmarkProviderId = 'groq' | 'openrouter' | 'ollama';

export interface BenchmarkConfig {
  provider: BenchmarkProviderId;
  model: string;
  pipeline: 1 | 2 | 3;
  promptVariant: PromptVariant;
  scenarioIds: string[];
  modes: Array<'direct' | 'rag'>;
  quantization: string | null;
  pin: string | null;
}

export function benchmarkEntries(scenarioIds: readonly string[]): ScenarioBatchEntry[] {
  const selected = REVIEW_SCENARIOS.filter((scenario) => scenarioIds.includes(scenario.id));
  const missing = scenarioIds.filter((id) => !selected.some((scenario) => scenario.id === id));
  if (missing.length > 0) throw new Error(`Unknown benchmark scenario: ${missing.join(', ')}`);
  return emptyBatch(selected);
}


export function benchmarkFileName(
  config: Pick<BenchmarkConfig, 'provider' | 'model' | 'promptVariant'>,
  runId?: string,
): string {
  const model = config.model.replace(/[^A-Za-z0-9._-]+/g, '_');
  const suffix = runId ? `-${runId.replace(/[^A-Za-z0-9_-]/g, '_')}` : '';

  const name = `benchmark-${config.provider}-${model}-${config.promptVariant}${suffix}.json`;

  if (FROZEN_RESULT_NAMES.includes(name)) {
    throw new Error(`Benchmark refused to write frozen result ${name}`);
  }

  return name;
}

export function parseBenchmarkConfig(env: Record<string, string | undefined>): BenchmarkConfig {
  const provider = env.REVIEW_BENCH_PROVIDER?.trim();
  if (provider !== 'groq' && provider !== 'openrouter' && provider !== 'ollama') {
    throw new Error('Set REVIEW_BENCH_PROVIDER to groq, openrouter, or ollama.');
  }
  const model = env.REVIEW_BENCH_MODEL?.trim() ?? '';
  if (!model) throw new Error('Set REVIEW_BENCH_MODEL to an explicit model id. This benchmark does not choose one.');
  const pipelineRaw = env.REVIEW_BENCH_PIPELINE?.trim() || '3';
  if (pipelineRaw !== '1' && pipelineRaw !== '2' && pipelineRaw !== '3') throw new Error('REVIEW_BENCH_PIPELINE must be 1, 2, or 3.');
  const pipeline = Number(pipelineRaw) as 1 | 2 | 3;
  const promptVariant = env.REVIEW_BENCH_PROMPT?.trim() || 'baseline';
  if (promptVariant !== 'baseline' && promptVariant !== 'few-shot') throw new Error('REVIEW_BENCH_PROMPT must be baseline or few-shot.');
  if (promptVariant === 'few-shot' && pipeline !== 3) throw new Error('The few-shot prompt is only defined for pipeline v3.');
  const scenarioIds = (env.REVIEW_BENCH_SCENARIOS?.trim() || SMOKE_SCENARIO_IDS.join(',')).split(',').map((id) => id.trim()).filter(Boolean);
  const modes = (env.REVIEW_BENCH_MODES?.trim() || 'direct,rag').split(',').map((mode) => mode.trim()).filter((mode): mode is 'direct' | 'rag' => mode === 'direct' || mode === 'rag');
  if (modes.length !== 2) throw new Error('The benchmark compares direct and RAG. Set REVIEW_BENCH_MODES to direct,rag.');
  const quantization = env.REVIEW_BENCH_QUANTIZATION?.trim() || null;
  const pin = provider === 'openrouter' ? env.REVIEW_BENCH_PIN?.trim() || null : null;
  return { provider, model, pipeline, promptVariant, scenarioIds, modes, quantization, pin };
}

/** Categories the runner can see from a saved call. Missing metadata stays null elsewhere. */
export function benchmarkErrorCategory(call: Pick<ModeCallRecord, 'error' | 'validationStatus' | 'schemaValid'>): string | null {
  if (call.validationStatus === 'accepted') return null;
  const error = call.error ?? '';
  if (/does not provide the requested structured output/i.test(error)) return 'structured_output';
  if (/is not installed|does not download models/i.test(error)) return 'missing_model';
  if (/consent|secret-like/i.test(error)) return 'consent';
  if (/HTTP 429|rate_limit/i.test(error)) return 'rate_limit';
  if (/json_validate_failed|does not match the v2 explanation schema/i.test(error)) return 'schema';
  if (call.schemaValid === false && call.validationStatus === 'rejected') return 'schema';
  if (call.validationStatus === 'rejected') return 'validation';
  if (error) return 'provider';
  return 'validation';
}
