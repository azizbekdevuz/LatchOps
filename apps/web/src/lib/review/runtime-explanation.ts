import { ollamaProvider } from './llm';
import { HOSTED_REVIEW_MODEL, hostedReviewConfigured, selectedReviewProvider } from './hosted-review';
import { selectRagContext } from './retrieval';
import { KNOWLEDGE_BASE } from './knowledge';
import type { BuiltPrompt } from './prompt';
import { detectSecrets } from './redact';
import { evaluateStructuredReview, prepareStructuredReview, renderStructuredExplanation, STRUCTURED_DECISION_OUTPUT_SCHEMA, STRUCTURED_DECISION_REVISION,
  STRUCTURED_EVIDENCE_OUTPUT_SCHEMA, STRUCTURED_EVIDENCE_REVISION } from './structured-pipeline';
import type { EvidenceSnapshot, ExplanationMode } from './types';

export function localReviewModelUrl(): string {
  const url = new URL(process.env.REVIEW_OLLAMA_URL ?? 'http://127.0.0.1:11434');
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Review model URL must be an HTTP loopback origin');
  }
  return url.origin;
}

export function runtimeReviewProvider() {
  if (selectedReviewProvider() === 'anthropic') {
    return { id: 'anthropic', model: HOSTED_REVIEW_MODEL, local: false, configured: hostedReviewConfigured() } as const;
  }
  const model = process.env.REVIEW_OLLAMA_MODEL ?? 'qwen2.5:3b';
  return {
    id: 'ollama' as const, model, local: true as const,
    complete(prompt: BuiltPrompt) {
      return ollamaProvider({ model, baseUrl: localReviewModelUrl(), schema: STRUCTURED_DECISION_OUTPUT_SCHEMA }).complete(prompt);
    },
  };
}

export function prepareRuntimeExplanation(incidentId: string, evidence: EvidenceSnapshot, mode: ExplanationMode,
  revision: typeof STRUCTURED_DECISION_REVISION | typeof STRUCTURED_EVIDENCE_REVISION = STRUCTURED_DECISION_REVISION) {
  const rag = mode === 'rag' ? selectRagContext(evidence.items, KNOWLEDGE_BASE) : null;
  const evidenceIds = (rag?.evidence ?? evidence.items).map((item) => item.id);
  const context = prepareStructuredReview({ incidentId, items: evidence.items, authorizedEvidenceIds: evidenceIds }, revision);
  const prompt: BuiltPrompt = { ...context.prompt, mode, contextIds: evidenceIds, evidenceIds,
    knowledgeIds: [], retrievalQuery: rag?.query ?? null, factEvidenceIds: [...new Set(context.facts.map((fact) => fact.evidenceId))] };
  return { context, prompt, schema: revision === STRUCTURED_DECISION_REVISION ? STRUCTURED_DECISION_OUTPUT_SCHEMA : STRUCTURED_EVIDENCE_OUTPUT_SCHEMA };
}

export const MAX_REVIEW_OUTPUT_CHARS = 20_000;

export function evaluateRuntimeExplanation(raw: string, context: ReturnType<typeof prepareRuntimeExplanation>['context']) {
  const reason = !context.canGenerate ? 'No authorized conflict fact supports all required sections.'
    : raw.length > MAX_REVIEW_OUTPUT_CHARS ? 'Model response exceeds the Review output limit.'
    : detectSecrets(raw).length ? 'Model response contains sensitive material.' : null;
  const grounding = reason ? { status: 'rejected' as const, schemaValid: false, reasons: [reason] }
    : evaluateStructuredReview(raw, context);
  const decisionUsefulness = 'decisionUsefulness' in grounding ? grounding.decisionUsefulness : undefined;
  const validation = decisionUsefulness?.status === 'fail'
    ? { status: 'rejected' as const, schemaValid: true, reasons: decisionUsefulness.reasons }
    : grounding;
  return { validation, groundingStatus: grounding.status, decisionUsefulness, renderedExplanation: renderStructuredExplanation(context, validation) };
}
