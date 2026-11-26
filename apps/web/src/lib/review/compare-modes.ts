import type { RecoveryPlanV1, RepoSignalsV1 } from '@latchops/schema';
import { GROQ_GENERATION } from './groq';
import { EXPLANATION_SAMPLING, type LlmProvider } from './llm';
import { buildPrompt } from './prompt';
import { redactText } from './redact';
import { EXPLANATION_SCHEMA_VERSION, type EvidenceItem, type ExplanationMode, type KnowledgeChunk } from './types';
import { validateExplanation } from './validate';

export interface ModeCallRecord {
  mode: ExplanationMode;
  provider: string;
  model: string;
  /** Fixture and draft outputs stay false. Only a live provider call can be true. */
  countsAsModelEvaluation: boolean;
  schemaVersion: number;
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
}): Promise<ModeCallRecord[]> {
  const countable = countsAsModelEvaluation(input.provider.id);
  const calls: ModeCallRecord[] = [];
  for (const mode of ['direct', 'rag'] as const) {
    const prompt = buildPrompt(input.items, mode);
    const leakedFactIds = prompt.factEvidenceIds.filter((id) => !prompt.contextIds.includes(id));
    try {
      const result = await input.provider.complete(prompt);
      const { report, output } = validateExplanation(result.raw, {
        prompt,
        items: input.items,
        knowledge: input.knowledge,
        plan: input.plan,
        signals: input.signals,
      });
      calls.push({
        mode,
        provider: result.provider,
        model: result.model,
        countsAsModelEvaluation: countable,
        schemaVersion: EXPLANATION_SCHEMA_VERSION,
        settings: generationSettings(input.provider.id),
        evidenceIds: prompt.evidenceIds,
        factEvidenceIds: prompt.factEvidenceIds,
        leakedFactIds,
        promptChars: prompt.user.length,
        rawOutput: redactText(result.raw).text,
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
        settings: generationSettings(input.provider.id),
        evidenceIds: prompt.evidenceIds,
        factEvidenceIds: prompt.factEvidenceIds,
        leakedFactIds,
        promptChars: prompt.user.length,
        rawOutput: null,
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
