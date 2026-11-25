import { extractFacts, type AssignmentChange, type ConflictFact } from './facts';
import { buildPrompt } from './prompt';
import type { EvidenceItem, ExplanationMode } from './types';
import { EXPLANATION_SCHEMA_VERSION } from './types';

function byKind(items: EvidenceItem[], kind: EvidenceItem['kind']): EvidenceItem[] {
  return items.filter((item) => item.kind === kind);
}

function side(change: AssignmentChange, which: 'ours' | 'theirs'): string {
  const value = change[which];
  return value === null ? `${which} has no ${change.key}` : `${which} ${change.key}=${value}`;
}

function span(conflict: ConflictFact): string {
  return `${conflict.evidenceId} ${conflict.source}`;
}

/**
 * Deterministic explanation built only from extracted evidence facts.
 * It is a fixture for grounding tests. It is not a model response.
 */
export function draftExplanation(items: EvidenceItem[], mode: ExplanationMode = 'direct'): string {
  const sheet = extractFacts(items);
  const prompt = buildPrompt(items, mode);
  const worktree = byKind(items, 'worktree').find((item) => item.text.includes('conflicted_list='));
  const operation = items.find((item) => item.id === sheet.operationEvidenceId);
  const branch = items.find((item) => item.id === sheet.branchEvidenceId);
  const message = items.find((item) => item.id === sheet.mergeMessageEvidenceId);
  const recommended = byKind(items, 'alternative').find((item) => item.text.includes('recommended_by_engine=true'));
  const recommendedId = recommended?.text.match(/id=([^;]+)/)?.[1] ?? null;
  const conflict = sheet.conflicts.find((entry) => entry.changes.length > 0) ?? sheet.conflicts[0];
  const claims: Array<Record<string, unknown>> = [];

  const stateCitations = [operation?.id, branch?.id, worktree?.id, message?.id].filter((id): id is string => typeof id === 'string' && prompt.contextIds.includes(id));
  const pathList = sheet.conflictedPaths.join(', ') || 'unknown';
  const branchName = sheet.branch ?? 'unknown';
  const incoming = sheet.mergeMessageBranch && message && stateCitations.includes(message.id) ? ` The merge message names ${sheet.mergeMessageBranch}.` : '';
  claims.push({
    id: 'C1',
    text: `A merge is ${sheet.mergeInProgress ? 'in progress' : 'not shown as in progress'} on branch ${branchName}. Conflicted paths: ${pathList}.${incoming}`,
    type: 'state',
    key: true,
    basis: 'fact',
    citations: stateCitations.length > 0 ? stateCitations : [items[0]?.id].filter(Boolean),
    confidence: 'high',
  });

  if (conflict && prompt.contextIds.includes(conflict.evidenceId)) {
    const pairs: AssignmentChange[][] = [];
    for (let index = 0; index < conflict.changes.length && pairs.length < 2; index += 2) {
      pairs.push(conflict.changes.slice(index, index + 2));
    }
    for (const pair of pairs) {
      const text = pair.map((change) => `${side(change, 'ours')}; ${side(change, 'theirs')}`).join('. ');
      claims.push({
        id: `C${claims.length + 1}`,
        text: `${conflict.path} ${text}.`.slice(0, 300),
        type: 'state',
        key: true,
        basis: 'fact',
        citations: [conflict.evidenceId],
        spans: [span(conflict)],
        confidence: 'high',
      });
    }
    if (conflict.changes.length > 0 && prompt.knowledgeIds.includes('K6')) {
      const sample = conflict.changes[0];
      claims.push({
        id: `C${claims.length + 1}`,
        text: `Choosing theirs would keep ${sample.key}=${sample.theirs}. The runbook says deployment configuration conflicts change runtime behaviour and need a human decision.`,
        type: 'risk',
        key: false,
        basis: 'inference',
        citations: [conflict.evidenceId, 'K6'],
        confidence: 'medium',
      });
    }
    claims.push({
      id: `C${claims.length + 1}`,
      text: 'The pre-merge base assignment is not in the captured hunk, so the original value is unknown.',
      type: 'state',
      key: false,
      basis: 'unknown',
      citations: [conflict.evidenceId],
      confidence: 'low',
    });
  }

  if (recommended && recommendedId && prompt.contextIds.includes(recommended.id)) {
    claims.push({
      id: `C${claims.length + 1}`,
      text: `The deterministic plan marks ${recommendedId} as its recommendation. That is not a verdict.`,
      type: 'option',
      key: true,
      basis: 'fact',
      citations: [recommended.id],
      confidence: 'high',
    });
  }

  return JSON.stringify({
    schemaVersion: EXPLANATION_SCHEMA_VERSION,
    summary: conflict
      ? `Merge on ${branchName} stopped with competing assignments in ${conflict.path}. The captured hunk does not include the pre-merge base, and it does not decide which side to keep.`
      : 'The captured evidence does not include a two-sided conflict hunk, so the competing values are unknown.',
    claims,
    uncertainties: sheet.unknown.slice(0, 4),
    recommendedAlternativeId: recommendedId,
    humanDecisionNeeded: 'Choose which captured side to keep, or abort. The evidence does not make that choice.',
  });
}
