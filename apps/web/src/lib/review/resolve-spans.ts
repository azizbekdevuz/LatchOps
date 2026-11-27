import { conflictSides } from './facts';
import type { BuiltPrompt } from './prompt';
import type { EvidenceItem, ExplanationOutput, ValidationReport } from './types';
import { emptyReport, extractJsonObject, validateExplanation, type ValidationContext } from './validate';

const ASSIGN_RE = /\b[A-Z][A-Z0-9_]{2,}\s*=\s*[^\s,;)'"`]+/g;

export interface SpanResolution {
  claimId: string;
  /** Canonical `id source` strings written by this program. Empty when resolution fails closed. */
  spans: string[];
  unresolved: string[];
}

export interface PipelineV2Result {
  report: ValidationReport;
  output: ExplanationOutput | null;
  /** Model JSON after deterministic spans were added. Null when the model JSON could not be adapted. */
  resolvedRaw: string | null;
  resolutions: SpanResolution[];
}

function assignmentKeys(text: string): string[] {
  const keys: string[] = [];
  for (const match of text.matchAll(ASSIGN_RE)) {
    const key = match[0].replace(/\s*=\s*/, '=').split('=')[0];
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

/**
 * Attach source spans from conflict evidence the claim already cites.
 * Unknown ids are ignored here. Ambiguous or missing keys produce no span.
 */
export function resolveAssignmentSpans(
  claim: { id?: string; text: string; citations: string[] },
  ctx: { prompt: Pick<BuiltPrompt, 'contextIds'>; items: EvidenceItem[] },
): SpanResolution {
  const allowed = new Set(ctx.prompt.contextIds);
  const cited = claim.citations.filter((id) => allowed.has(id) && id.startsWith('E'));
  const sides = conflictSides(ctx.items.filter((item) => cited.includes(item.id)));
  const keys = assignmentKeys(claim.text);
  if (keys.length === 0) return { claimId: claim.id ?? '', spans: [], unresolved: [] };
  const unresolved: string[] = [];
  const spans: string[] = [];
  for (const key of keys) {
    const holders = sides.filter((row) => row.ours.has(key) || row.theirs.has(key));
    if (holders.length === 1) {
      const span = `${holders[0].evidenceId} ${holders[0].source}`;
      if (!spans.includes(span)) spans.push(span);
      continue;
    }
    spans.length = 0;
    unresolved.push(holders.length === 0 ? `no authorized evidence source for ${key}` : `ambiguous evidence source for ${key}`);
  }
  if (unresolved.length > 0) return { claimId: claim.id ?? '', spans: [], unresolved };
  return { claimId: claim.id ?? '', spans, unresolved: [] };
}

const V2_ROOT_KEYS = ['schemaVersion', 'recommendedAlternativeId', 'humanDecisionNeeded', 'summary', 'uncertainties', 'claims'] as const;
const V2_CLAIM_KEYS = ['id', 'text', 'type', 'key', 'citations', 'confidence', 'basis'] as const;

/** Field paths only. Values from the model are not included. */
export function rawV2SchemaErrors(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['(root): type'];
  const root = value as Record<string, unknown>;
  for (const key of V2_ROOT_KEYS) if (!(key in root)) errors.push(`${key}: required`);
  for (const key of Object.keys(root)) if (!V2_ROOT_KEYS.includes(key as (typeof V2_ROOT_KEYS)[number])) errors.push(`${key}: additional property`);
  if ('schemaVersion' in root && root.schemaVersion !== 1) errors.push('schemaVersion: const');
  if ('recommendedAlternativeId' in root && root.recommendedAlternativeId !== null && typeof root.recommendedAlternativeId !== 'string') {
    errors.push('recommendedAlternativeId: type');
  }
  if ('humanDecisionNeeded' in root && typeof root.humanDecisionNeeded !== 'string') errors.push('humanDecisionNeeded: type');
  if (typeof root.humanDecisionNeeded === 'string' && root.humanDecisionNeeded.length > 400) errors.push('humanDecisionNeeded: maxLength');
  if ('summary' in root && typeof root.summary !== 'string') errors.push('summary: type');
  if (typeof root.summary === 'string' && root.summary.length > 600) errors.push('summary: maxLength');
  if ('uncertainties' in root && !Array.isArray(root.uncertainties)) errors.push('uncertainties: type');
  if (Array.isArray(root.uncertainties)) {
    if (root.uncertainties.length < 1 || root.uncertainties.length > 6) errors.push('uncertainties: items');
    root.uncertainties.forEach((item, index) => {
      if (typeof item !== 'string') errors.push(`uncertainties[${index}]: type`);
      else if (item.length > 300) errors.push(`uncertainties[${index}]: maxLength`);
    });
  }
  if ('claims' in root && !Array.isArray(root.claims)) errors.push('claims: type');
  if (Array.isArray(root.claims)) {
    if (root.claims.length < 1 || root.claims.length > 6) errors.push('claims: items');
    root.claims.forEach((claim, index) => {
      if (!claim || typeof claim !== 'object' || Array.isArray(claim)) {
        errors.push(`claims[${index}]: type`);
        return;
      }
      const row = claim as Record<string, unknown>;
      for (const key of V2_CLAIM_KEYS) if (!(key in row)) errors.push(`claims[${index}].${key}: required`);
      for (const key of Object.keys(row)) if (!V2_CLAIM_KEYS.includes(key as (typeof V2_CLAIM_KEYS)[number])) errors.push(`claims[${index}].${key}: additional property`);
      if ('id' in row && typeof row.id !== 'string') errors.push(`claims[${index}].id: type`);
      if (typeof row.id === 'string' && row.id.length > 8) errors.push(`claims[${index}].id: maxLength`);
      if ('text' in row && typeof row.text !== 'string') errors.push(`claims[${index}].text: type`);
      if (typeof row.text === 'string' && row.text.length > 300) errors.push(`claims[${index}].text: maxLength`);
      if ('type' in row && (typeof row.type !== 'string' || !['state', 'cause', 'risk', 'option'].includes(row.type))) errors.push(`claims[${index}].type: enum`);
      if ('key' in row && typeof row.key !== 'boolean') errors.push(`claims[${index}].key: type`);
      if ('confidence' in row && (typeof row.confidence !== 'string' || !['high', 'medium', 'low'].includes(row.confidence))) errors.push(`claims[${index}].confidence: enum`);
      if ('basis' in row && (typeof row.basis !== 'string' || !['fact', 'inference', 'unknown'].includes(row.basis))) errors.push(`claims[${index}].basis: enum`);
      if ('citations' in row && !Array.isArray(row.citations)) errors.push(`claims[${index}].citations: type`);
      if (Array.isArray(row.citations)) {
        if (row.citations.length < 1 || row.citations.length > 6) errors.push(`claims[${index}].citations: items`);
        row.citations.forEach((citation, citationIndex) => {
          if (typeof citation !== 'string') errors.push(`claims[${index}].citations[${citationIndex}]: type`);
          else if (citation.length > 8) errors.push(`claims[${index}].citations[${citationIndex}]: maxLength`);
        });
      }
    });
  }
  return errors;
}

export function adaptV2ModelOutput(
  parsed: unknown,
  ctx: { prompt: Pick<BuiltPrompt, 'contextIds'>; items: EvidenceItem[] },
): { value: unknown; resolutions: SpanResolution[] } | null {
  if (rawV2SchemaErrors(parsed).length > 0) return null;
  const root = structuredClone(parsed) as Record<string, unknown>;
  const resolutions: SpanResolution[] = [];
  root.claims = (root.claims as unknown[]).map((claim) => {
    const row = { ...(claim as Record<string, unknown>) };
    const citations = (row.citations as string[]);
    const resolution = resolveAssignmentSpans({ id: String(row.id), text: String(row.text), citations }, ctx);
    resolutions.push(resolution);
    return { ...row, spans: resolution.spans };
  });
  return { value: root, resolutions };
}

function rejectUnresolved(report: ValidationReport, resolutions: SpanResolution[]): ValidationReport {
  const failures = resolutions.filter((resolution) => resolution.unresolved.length > 0);
  if (failures.length === 0) return report;
  const claimChecks = report.claimChecks.map((check) => ({ ...check, reasons: [...check.reasons] }));
  for (const failure of failures) {
    const check = claimChecks.find((item) => item.claimId === failure.claimId);
    if (!check) continue;
    check.reasons.push(...failure.unresolved);
    check.support = 'unsupported';
  }
  const unsupportedKeyClaims = claimChecks.filter((check) => check.key && check.support === 'unsupported').length;
  const unsupportedClaims = claimChecks.filter((check) => check.support === 'unsupported').length;
  const rejectionReasons = [...report.rejectionReasons];
  if (!rejectionReasons.includes('citation source unresolved')) rejectionReasons.push('citation source unresolved');
  if (unsupportedKeyClaims > 0 && !rejectionReasons.some((reason) => reason.includes('key claim(s) not supported'))) {
    rejectionReasons.push(`${unsupportedKeyClaims} key claim(s) not supported by cited evidence`);
  }
  return {
    ...report,
    status: 'rejected',
    claimChecks,
    unsupportedKeyClaims,
    unsupportedClaims,
    rejectionReasons,
  };
}

/**
 * Pipeline v2. The raw model text is not rewritten in place. Schema-invalid
 * JSON is returned as a failure and is not repaired.
 */
export function validatePipelineV2(raw: string, ctx: ValidationContext): PipelineV2Result {
  let parsed: unknown;
  try {
    parsed = extractJsonObject(raw);
  } catch {
    return { report: emptyReport('model output is not valid JSON'), output: null, resolvedRaw: null, resolutions: [] };
  }
  const schemaErrors = rawV2SchemaErrors(parsed);
  if (schemaErrors.length > 0) {
    return {
      report: { ...emptyReport('output does not match the v2 explanation schema'), schemaErrors },
      output: null,
      resolvedRaw: null,
      resolutions: [],
    };
  }
  const adapted = adaptV2ModelOutput(parsed, ctx);
  if (!adapted) {
    return { report: emptyReport('output does not match the v2 explanation schema'), output: null, resolvedRaw: null, resolutions: [] };
  }
  const resolvedRaw = JSON.stringify(adapted.value);
  const validated = validateExplanation(resolvedRaw, ctx);
  return {
    report: rejectUnresolved(validated.report, adapted.resolutions),
    output: validated.output,
    resolvedRaw,
    resolutions: adapted.resolutions,
  };
}

const FORMAT_RE = /^span is not exactly/;
const MISSING_EVIDENCE_RE = /^(?:no authorized evidence source|ambiguous evidence source)/;

/**
 * One unsupported key claim lands in exactly one bucket.
 * Missing or ambiguous evidence is not a span-copying error.
 * Any factual, side, or citation failure wins over a format reason.
 */
export function classifyKeyClaimReasons(reasons: string[]): 'format' | 'missing-evidence' | 'substantive-grounding' {
  if (reasons.some((reason) => !FORMAT_RE.test(reason) && !MISSING_EVIDENCE_RE.test(reason))) return 'substantive-grounding';
  if (reasons.some((reason) => MISSING_EVIDENCE_RE.test(reason))) return 'missing-evidence';
  return 'format';
}

export interface V2OutcomeSummary {
  attempted: number;
  accepted: number;
  schemaFailures: number;
  providerFailures: number;
  validationRejections: number;
  unsupportedKeyClaims: number;
  keyClaimsOnValidOutput: number;
  formatKeyClaims: number;
  missingEvidenceKeyClaims: number;
  substantiveKeyClaims: number;
}

/** Call totals partition every attempt. Key-claim buckets partition unsupported key claims once. */
export function summarizeV2Calls(calls: Array<{
  error: string | null;
  schemaValid: boolean;
  validationStatus: string;
  unsupportedKeyClaims: number;
  keyClaims: number;
  claimChecks: Array<{ id: string; support: string; reasons: string[] }>;
  validatedOutput: unknown;
}>): V2OutcomeSummary {
  const schemaError = (error: string | null) => error != null && /json_validate_failed|missing_properties=|invalid_fields=|schema_gap=/.test(error);
  let accepted = 0;
  let schemaFailures = 0;
  let providerFailures = 0;
  let validationRejections = 0;
  let unsupportedKeyClaims = 0;
  let keyClaimsOnValidOutput = 0;
  let formatKeyClaims = 0;
  let missingEvidenceKeyClaims = 0;
  let substantiveKeyClaims = 0;
  for (const call of calls) {
    if (schemaError(call.error) || (call.error == null && call.schemaValid === false)) {
      schemaFailures += 1;
      continue;
    }
    if (call.error != null) {
      providerFailures += 1;
      continue;
    }
    if (call.validationStatus === 'accepted') accepted += 1;
    else validationRejections += 1;
    unsupportedKeyClaims += call.unsupportedKeyClaims;
    keyClaimsOnValidOutput += call.keyClaims;
    const claims = (call.validatedOutput as { claims?: Array<{ id?: string; key?: boolean }> } | null)?.claims ?? [];
    const keyIds = new Set(claims.filter((claim) => claim.key === true && typeof claim.id === 'string').map((claim) => claim.id as string));
    for (const check of call.claimChecks) {
      if (check.support === 'supported' || !keyIds.has(check.id)) continue;
      const kind = classifyKeyClaimReasons(check.reasons);
      if (kind === 'format') formatKeyClaims += 1;
      else if (kind === 'missing-evidence') missingEvidenceKeyClaims += 1;
      else substantiveKeyClaims += 1;
    }
  }
  return {
    attempted: calls.length,
    accepted,
    schemaFailures,
    providerFailures,
    validationRejections,
    unsupportedKeyClaims,
    keyClaimsOnValidOutput,
    formatKeyClaims,
    missingEvidenceKeyClaims,
    substantiveKeyClaims,
  };
}

export function parseV2Checkpoint(raw: string | null): { scenarios: unknown[] } | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('V2 evaluation checkpoint is unreadable. Refusing to reset saved history.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('V2 evaluation checkpoint is structurally invalid. Refusing to reset saved history.');
  }
  const body = parsed as { pipelineVersion?: unknown; scenarios?: unknown };
  if (body.pipelineVersion !== 2 || !Array.isArray(body.scenarios)) {
    throw new Error('V2 evaluation checkpoint is structurally invalid. Refusing to reset saved history.');
  }
  for (const entry of body.scenarios) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('V2 evaluation checkpoint is structurally invalid. Refusing to reset saved history.');
    }
    const row = entry as { id?: unknown; calls?: unknown; attempts?: unknown };
    if (typeof row.id !== 'string' || !Array.isArray(row.calls) || !Array.isArray(row.attempts)) {
      throw new Error('V2 evaluation checkpoint is structurally invalid. Refusing to reset saved history.');
    }
  }
  return { scenarios: body.scenarios };
}
