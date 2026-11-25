import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { MERGE_CONFLICT_DEMO, builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import { draftExplanation } from './draft';
import { extractFacts, parseAssignments, type FactSheet } from './facts';
import { KNOWLEDGE_BASE } from './knowledge';
import { buildPrompt } from './prompt';
import { buildEvidence } from './evidence';
import { selectRagContext } from './retrieval';
import { validateExplanation } from './validate';
import { EXPLANATION_SCHEMA_VERSION } from './types';

export interface LiveModelRecord {
  status: 'blocked' | 'evaluated';
  reason?: string;
  provider?: string;
  model?: string;
  mode?: 'direct' | 'rag';
  schemaVersion?: number;
  evidenceIds?: string[];
  validationStatus?: 'accepted' | 'rejected';
  rejectionReasons?: string[];
  unsupportedKeyClaims?: number;
  keyClaims?: number;
  latencyMs?: number | null;
  promptTokens?: number | null;
  outputTokens?: number | null;
}

function sideMap(text: string): Record<string, string> {
  return Object.fromEntries(parseAssignments(text));
}

/** Ground truth from the S01 fixture, compared with facts copied out of its evidence. */
export function buildS01EvidenceRecord(live: LiveModelRecord) {
  const snapshot = builtInBrokenSnapshot();
  const signals = computeRepoSignals(snapshot);
  const plan = generateRecoveryPlan({ snapshot, signals });
  const { evidence } = buildEvidence({ snapshot, signals, plan });
  const items = evidence.items;
  const sheet = extractFacts(items);
  const rag = selectRagContext(items, KNOWLEDGE_BASE);
  const direct = buildPrompt(items, 'direct');
  const ragPrompt = buildPrompt(items, 'rag');
  const drafted = validateExplanation(draftExplanation(items, 'direct'), {
    prompt: direct,
    items,
    knowledge: KNOWLEDGE_BASE,
    plan,
    signals,
  });
  const base = sideMap(MERGE_CONFLICT_DEMO.baseEnv);
  const ours = sideMap(MERGE_CONFLICT_DEMO.mainEnv);
  const theirs = sideMap(MERGE_CONFLICT_DEMO.releaseEnv);
  const conflict = sheet.conflicts[0];
  const compared = conflict
    ? conflict.changes.map((change) => ({
        key: change.key,
        evidenceOurs: change.ours,
        evidenceTheirs: change.theirs,
        scenarioOurs: ours[change.key] ?? null,
        scenarioTheirs: theirs[change.key] ?? null,
        scenarioBase: base[change.key] ?? null,
        baseInEvidence: false,
        agrees: change.ours === (ours[change.key] ?? null) && change.theirs === (theirs[change.key] ?? null),
      }))
    : [];

  return {
    scenarioId: 'S01' as const,
    schemaVersion: EXPLANATION_SCHEMA_VERSION,
    evidenceSource: 'builtInBrokenSnapshot, same deploy.env sides as scenario S01',
    factSheet: sheet satisfies FactSheet,
    groundTruth: {
      path: MERGE_CONFLICT_DEMO.conflictPath,
      branch: 'main',
      incomingBranch: MERGE_CONFLICT_DEMO.releaseBranch,
      compared,
    },
    retrieval: {
      pinnedIncludesConflict: rag.evidence.some((item) => item.kind === 'conflict'),
      evidenceIds: rag.evidence.map((item) => item.id),
      knowledgeIds: rag.knowledge.map((chunk) => chunk.id),
      directContextIds: direct.contextIds,
      ragContextIds: ragPrompt.contextIds,
    },
    deterministicDraft: {
      provider: 'none',
      status: drafted.report.status,
      unsupportedKeyClaims: drafted.report.unsupportedKeyClaims,
      keyClaims: drafted.report.keyClaims,
      claimBasis: drafted.report.claimChecks.map((check) => ({
        id: check.claimId,
        basis: check.basis ?? null,
        support: check.support,
        reasons: check.reasons,
      })),
    },
    liveModel: live,
  };
}

export function renderS01RecordMarkdown(record: ReturnType<typeof buildS01EvidenceRecord>): string {
  const rows = record.groundTruth.compared
    .map(
      (row) =>
        `| ${row.key} | ${row.scenarioBase ?? 'absent'} | ${row.evidenceOurs ?? 'absent'} | ${row.evidenceTheirs ?? 'absent'} | ${row.agrees ? 'yes' : 'NO'} | no |`,
    )
    .join('\n');
  const live = record.liveModel;
  const liveLines =
    live.status === 'blocked'
      ? [`Live model: blocked. ${live.reason ?? 'No authorized provider call was made.'}`, 'This file is not a model score.']
      : [
          `Live model: evaluated.`,
          `Provider: ${live.provider}. Model: ${live.model}. Mode: ${live.mode}.`,
          `Schema version: ${live.schemaVersion}. Evidence ids: ${(live.evidenceIds ?? []).join(', ')}.`,
          `Validation: ${live.validationStatus}. Unsupported key claims: ${live.unsupportedKeyClaims}/${live.keyClaims}.`,
          `Latency ms: ${live.latencyMs ?? 'n/a'}. Prompt tokens: ${live.promptTokens ?? 'n/a'}. Output tokens: ${live.outputTokens ?? 'n/a'}.`,
          `Rejection reasons: ${(live.rejectionReasons ?? []).join('; ') || 'none'}.`,
        ];
  return [
    '# S01 evidence record (generated)',
    '',
    'Scenario S01 uses the checkout deploy.env conflict. Base, ours, and theirs below are the fixture files. The explanation path sees only the captured ours and theirs hunk. Base is unknown to that path.',
    '',
    '| Key | Base (fixture, not in hunk) | Ours in evidence | Theirs in evidence | Evidence matches fixture | Base cited as fact |',
    '|---|---|---|---|---|---|',
    rows,
    '',
    `Fact sheet version: ${record.factSheet.version}. Branch: ${record.factSheet.branch}. Merge in progress: ${record.factSheet.mergeInProgress}. Incoming name from merge message: ${record.factSheet.mergeMessageBranch}.`,
    `Conflict evidence: ${record.factSheet.conflicts.map((conflict) => `${conflict.evidenceId} ${conflict.source}`).join('; ') || 'none'}.`,
    `Unknown: ${record.factSheet.unknown.join(' | ')}`,
    '',
    `RAG pinned the conflict hunk: ${record.retrieval.pinnedIncludesConflict}. RAG evidence: ${record.retrieval.evidenceIds.join(', ')}. RAG runbook: ${record.retrieval.knowledgeIds.join(', ')}.`,
    `Deterministic draft (not a model): ${record.deterministicDraft.status}. Unsupported key claims: ${record.deterministicDraft.unsupportedKeyClaims}/${record.deterministicDraft.keyClaims}.`,
    '',
    ...liveLines,
    '',
  ].join('\n');
}
