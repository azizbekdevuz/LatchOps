import { hashValue, sha256 } from './canonical';
import type { ModeCallRecord } from './compare-modes';
import { validatePipelineV3 } from './pipeline-v3';
import type { ValidationContext } from './validate';

export interface ArchivedValidationContext {
  context: ValidationContext;
  contextSha256: string;
  rawOutputSha256: string;
}

export function archiveValidationContext(context: ValidationContext, rawOutput: string): ArchivedValidationContext {
  return { context, contextSha256: hashValue(context), rawOutputSha256: sha256(rawOutput) };
}

/** Only an archive captured with the original response can authorize a replay. */
export function replayBenchmarkCall(call: Pick<ModeCallRecord, 'rawOutput' | 'pipelineVersion' | 'evidenceIds'> & { replay?: ArchivedValidationContext }) {
  const { rawOutput, replay } = call;
  if (typeof rawOutput !== 'string' || rawOutput.length === 0) return { reason: 'No saved raw output.' };
  if (call.pipelineVersion !== 3) return { reason: 'Only v3 benchmark outputs are supported.' };
  if (!replay) return { reason: 'Original validation context and content hashes were not archived. Matching fixture or citation IDs alone cannot establish equivalence.' };
  if (hashValue(replay.context) !== replay.contextSha256 || sha256(rawOutput) !== replay.rawOutputSha256) {
    return { reason: 'Archived context or raw output failed its integrity check.' };
  }
  const { items, knowledge, prompt } = replay.context;
  const evidenceIds = prompt.contextIds.filter((id) => id.startsWith('E'));
  const contextIds = new Set([...items, ...knowledge].map((item) => item.id));
  if (JSON.stringify(evidenceIds) !== JSON.stringify(call.evidenceIds) || prompt.contextIds.some((id) => !contextIds.has(id))) {
    return { reason: 'Archived citation identities do not match the recorded call.' };
  }
  return { report: validatePipelineV3(rawOutput, replay.context).report };
}
