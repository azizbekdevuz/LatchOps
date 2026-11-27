import type { RecoveryPlanV1, RepoSignalsV1 } from '@latchops/schema';
import { GROQ_GENERATION } from './groq';
import { EXPLANATION_SAMPLING, type LlmProvider } from './llm';
import { buildPrompt } from './prompt';
import { redactText } from './redact';
import { validatePipelineV3 } from './pipeline-v3';
import { validatePipelineV2 } from './resolve-spans';
import { EXPLANATION_SCHEMA_VERSION, type EvidenceItem, type ExplanationMode, type KnowledgeChunk } from './types';
import { validateExplanation } from './validate';

export interface ModeCallRecord {
  mode: ExplanationMode;
  provider: string;
  model: string;
  /** Fixture and draft outputs stay false. Only a live provider call can be true. */
  countsAsModelEvaluation: boolean;
  schemaVersion: number;
  /** 1 keeps model-authored spans. 2 resolves spans. 3 adds the factual-safety checks. */
  pipelineVersion: 1 | 2 | 3;
  schemaValid: boolean;
  settings: {
    temperature: number;
    seed: number;
    maxOutputTokens: number;
    reasoningEffort?: string;
    includeReasoning?: boolean;
  };
  evidenceIds: string[];
  factEvidenceIds: string[];
  leakedFactIds: string[];
  promptChars: number;
  rawOutput: string | null;
  /** Pipeline v2 JSON after deterministic span resolution. Null for v1 and for provider errors. */
  resolvedOutput: string | null;
  validatedOutput: unknown;
  validationStatus: 'accepted' | 'rejected' | 'error';
  rejectionReasons: string[];
  /** Per-claim support from the existing validator. A fixture call still fills this; it is not a model score. */
  claimChecks: Array<{ id: string; support: string; reasons: string[] }>;
  unsupportedKeyClaims: number;
  keyClaims: number;
  latencyMs: number | null;
  promptTokens: number | null;
  outputTokens: number | null;
  error: string | null;
}

export function countsAsModelEvaluation(providerId: string): boolean {
  return providerId !== 'fixture' && providerId !== 'none';
}

function generationSettings(providerId: string): ModeCallRecord['settings'] {
  if (providerId === 'groq') return { ...GROQ_GENERATION };
  return { ...EXPLANATION_SAMPLING };
}

/**
 * Direct and RAG use the same provider, sampling settings, and validator.
 * A thrown provider call is stored on that mode and does not invent a score.
 */
export async function compareExplanationModes(input: {
  items: EvidenceItem[];
  knowledge: KnowledgeChunk[];
  plan: RecoveryPlanV1;
  signals: RepoSignalsV1;
  provider: LlmProvider;
  /** Omit to run direct and RAG. A resume passes only the modes that do not already have an accepted call. */
  modes?: readonly ExplanationMode[];
  /** Default v1. v2 and v3 are opt-in and are not used by the live review service. */
  pipeline?: 1 | 2 | 3;
}): Promise<ModeCallRecord[]> {
  const pipeline = input.pipeline ?? 1;
  const countable = countsAsModelEvaluation(input.provider.id);
  const calls: ModeCallRecord[] = [];
  const modes = input.modes && input.modes.length > 0 ? input.modes : (['direct', 'rag'] as const);
  for (const mode of modes) {
    const prompt = buildPrompt(input.items, mode, { pipeline });
    const leakedFactIds = prompt.factEvidenceIds.filter((id) => !prompt.contextIds.includes(id));
    const validationContext = {
      prompt,
      items: input.items,
      knowledge: input.knowledge,
      plan: input.plan,
      signals: input.signals,
    };
    try {
      const result = await input.provider.complete(prompt);
      const validated = pipeline === 1
        ? { ...validateExplanation(result.raw, validationContext), resolvedRaw: null as string | null }
        : pipeline === 3
          ? validatePipelineV3(result.raw, validationContext)
          : validatePipelineV2(result.raw, validationContext);
      const { report, output } = validated;
      calls.push({
        mode,
        provider: result.provider,
        model: result.model,
        countsAsModelEvaluation: countable,
        schemaVersion: EXPLANATION_SCHEMA_VERSION,
        pipelineVersion: pipeline,
        schemaValid: report.schemaValid,
        settings: generationSettings(input.provider.id),
        evidenceIds: prompt.evidenceIds,
        factEvidenceIds: prompt.factEvidenceIds,
        leakedFactIds,
        promptChars: prompt.user.length,
        rawOutput: redactText(result.raw).text,
        resolvedOutput: validated.resolvedRaw === null ? null : redactText(validated.resolvedRaw).text,
        validatedOutput: output,
        validationStatus: report.status,
        rejectionReasons: report.rejectionReasons,
        claimChecks: report.claimChecks.map((check) => ({ id: check.claimId, support: check.support, reasons: check.reasons })),
        unsupportedKeyClaims: report.unsupportedKeyClaims,
        keyClaims: report.keyClaims,
        latencyMs: result.latencyMs,
        promptTokens: result.promptTokens,
        outputTokens: result.outputTokens,
        error: null,
      });
    } catch (error) {
      calls.push({
        mode,
        provider: input.provider.id,
        model: input.provider.model,
        countsAsModelEvaluation: false,
        schemaVersion: EXPLANATION_SCHEMA_VERSION,
        pipelineVersion: pipeline,
        schemaValid: false,
        settings: generationSettings(input.provider.id),
        evidenceIds: prompt.evidenceIds,
        factEvidenceIds: prompt.factEvidenceIds,
        leakedFactIds,
        promptChars: prompt.user.length,
        rawOutput: null,
        resolvedOutput: null,
        validatedOutput: null,
        validationStatus: 'error',
        rejectionReasons: [],
        claimChecks: [],
        unsupportedKeyClaims: 0,
        keyClaims: 0,
        latencyMs: null,
        promptTokens: null,
        outputTokens: null,
        error: redactText(error instanceof Error ? error.message : 'provider call failed').text.slice(0, 500),
      });
    }
  }
  return calls;
}
