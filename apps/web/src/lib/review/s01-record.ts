import { generateRecoveryPlan } from '@latchops/recovery-engine';
import { computeRepoSignals } from '@latchops/state-engine';
import { MERGE_CONFLICT_DEMO, builtInBrokenSnapshot } from '@/lib/isolation/demo-scenario';
import type { ModeCallRecord } from './compare-modes';
import { draftExplanation } from './draft';
import { extractFacts, parseAssignments, type FactSheet } from './facts';
import { KNOWLEDGE_BASE } from './knowledge';
import { buildPrompt } from './prompt';
import { buildEvidence } from './evidence';
import { crowdOutRelevantHunk, selectRagContext } from './retrieval';
import { validateExplanation } from './validate';
import { EXPLANATION_SCHEMA_VERSION } from './types';

export interface LiveModelRecord {
  status: 'blocked' | 'evaluated';
  /** True only when both modes were answered by a live provider. A blocked record and a fixture are false. */
  countsAsModelEvaluation: boolean;
  reason?: string;
  provider?: string;
  model?: string;
  settings?: ModeCallRecord['settings'];
  calls?: ModeCallRecord[];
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
      directFactsOutsideContext: direct.factEvidenceIds.filter((id) => !direct.contextIds.includes(id)),
      ragFactsOutsideContext: ragPrompt.factEvidenceIds.filter((id) => !ragPrompt.contextIds.includes(id)),
      crowding: crowdOutRelevantHunk(),
    },
    deterministicDraft: {
      provider: 'none',
      countsAsModelEvaluation: false,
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
  const callLines = (live.calls ?? []).flatMap((call) => [
    `- ${call.mode}: validation=${call.validationStatus}; unsupported key claims=${call.unsupportedKeyClaims}/${call.keyClaims}; latencyMs=${call.latencyMs ?? 'n/a'}; prompt tokens ${call.promptTokens ?? 'n/a'}; output tokens ${call.outputTokens ?? 'n/a'}; evidence=${call.evidenceIds.join(', ')}; error=${call.error ?? 'none'}; countsAsModelEvaluation=${call.countsAsModelEvaluation}.`,
    `  rejection: ${call.rejectionReasons.join('; ') || 'none'}.`,
    `  rejected claims: ${call.claimChecks.filter((check) => check.support !== 'supported').map((check) => `${check.id} ${check.reasons.join(', ')}`).join(' | ') || 'none'}.`,
  ]);
  const liveLines =
    live.status === 'blocked'
      ? [`LLM accuracy: blocked. ${live.reason ?? 'No authorized provider call was made.'}`, 'This is not a model score.']
      : [
          `LLM accuracy: evaluated. countsAsModelEvaluation=${live.countsAsModelEvaluation}.`,
          `Provider: ${live.provider}. Model: ${live.model}. Settings: temperature ${live.settings?.temperature}, seed ${live.settings?.seed}, maxOutputTokens ${live.settings?.maxOutputTokens}${live.settings?.reasoningEffort ? `, reasoningEffort ${live.settings.reasoningEffort}` : ''}.`,
          ...callLines,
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
    `Retrieval: pinned conflict included=${record.retrieval.pinnedIncludesConflict}. RAG evidence: ${record.retrieval.evidenceIds.join(', ')}. RAG runbook: ${record.retrieval.knowledgeIds.join(', ')}.`,
    `Fact-sheet evidence outside that mode's context: direct ${record.retrieval.directFactsOutsideContext.length}, RAG ${record.retrieval.ragFactsOutsideContext.length}.`,
    `Crowding probe: ${record.retrieval.crowding.distractors} irrelevant documents, top ${record.retrieval.crowding.k}. Pinned retrieval of ${record.retrieval.crowding.assignment}: ${record.retrieval.crowding.pinnedRetrievesRelevant}. BM25-only retrieval: ${record.retrieval.crowding.unpinnedRetrievesRelevant}.`,
    `Deterministic grounding fixture: ${record.deterministicDraft.status}. Unsupported key claims: ${record.deterministicDraft.unsupportedKeyClaims}/${record.deterministicDraft.keyClaims}. countsAsModelEvaluation=${record.deterministicDraft.countsAsModelEvaluation}.`,
    '',
    ...liveLines,
    '',
  ].join('\n');
}
