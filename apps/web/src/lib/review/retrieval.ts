import type { EvidenceItem, KnowledgeChunk } from './types';

export interface RetrievalDoc {
  id: string;
  text: string;
}

export interface RetrievalHit {
  id: string;
  score: number;
}

const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'it', 'on', 'for', 'with', 'be', 'by', 'as',
  'at', 'this', 'that', 'are', 'was', 'from', 'not', 'no', 'none', 'true', 'false',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_가-힣]+/)
    .filter((token) => token.length > 1 && !STOP.has(token));
}

/** Okapi BM25 (k1=1.2, b=0.75). Deterministic, local, no embedding service. */
export function bm25(docs: RetrievalDoc[], query: string, k: number): RetrievalHit[] {
  const k1 = 1.2;
  const b = 0.75;
  const tokenized = docs.map((doc) => tokenize(doc.text));
  const avgLen = tokenized.reduce((sum, t) => sum + t.length, 0) / Math.max(1, tokenized.length);
  const df = new Map<string, number>();
  for (const tokens of tokenized) {
    for (const term of new Set(tokens)) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const queryTerms = [...new Set(tokenize(query))];
  const n = docs.length;

  const hits = docs.map((doc, index) => {
    const tokens = tokenized[index];
    const tf = new Map<string, number>();
    for (const term of tokens) tf.set(term, (tf.get(term) ?? 0) + 1);
    let score = 0;
    for (const term of queryTerms) {
      const f = tf.get(term) ?? 0;
      if (!f) continue;
      const idf = Math.log(1 + (n - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * tokens.length) / avgLen)));
    }
    return { id: doc.id, score };
  });

  return hits
    .filter((hit) => hit.score > 0)
    .sort((x, y) => y.score - x.score || x.id.localeCompare(y.id, undefined, { numeric: true }))
    .slice(0, k);
}

/** Evidence kinds always included in RAG mode: the facts a reviewer cannot do without. */
export const PINNED_KINDS = new Set(['classification', 'operation', 'branch', 'worktree', 'conflict', 'plan', 'alternative']);

export interface RagContext {
  evidence: EvidenceItem[];
  knowledge: KnowledgeChunk[];
  query: string;
}

export const RAG_EVIDENCE_K = 6;
export const RAG_KNOWLEDGE_K = 3;

export interface RetrievalOptions {
  /**
   * Conflict hunks are pinned by default so a reviewer still sees them.
   * Set false to measure whether BM25 would have retrieved those hunks on its own.
   */
  pinConflicts?: boolean;
}

/** Reviewer question plus labels already on screen. It does not include assignment values parsed from hunks. */
export function buildRagQuery(items: EvidenceItem[]): string {
  const worktree = items.find((item) => item.kind === 'worktree')?.text ?? '';
  const conflictPaths = items
    .filter((item) => item.kind === 'conflict')
    .map((item) => item.label)
    .join(' ');
  return `merge conflict MERGE_HEAD unmerged conflict markers complete abort risk deployment configuration ${worktree} ${conflictPaths}`;
}

/**
 * Hybrid selection: pinned core facts + top-k BM25 over the remaining
 * evidence + top-k runbook chunks. Returned in original ID order.
 */
export function selectRagContext(items: EvidenceItem[], knowledge: KnowledgeChunk[], options: RetrievalOptions = {}): RagContext {
  const query = buildRagQuery(items);
  const pinConflicts = options.pinConflicts !== false;
  const pinned = items.filter((item) => PINNED_KINDS.has(item.kind) && (pinConflicts || item.kind !== 'conflict'));
  const rest = items.filter((item) => !pinned.includes(item));
  const evidenceHits = bm25(
    rest.map((item) => ({ id: item.id, text: `${item.label} ${item.text}` })),
    query,
    RAG_EVIDENCE_K,
  );
  const chosen = new Set([...pinned.map((item) => item.id), ...evidenceHits.map((hit) => hit.id)]);
  const knowledgeHits = bm25(
    knowledge.map((chunk) => ({ id: chunk.id, text: `${chunk.title} ${chunk.text}` })),
    query,
    RAG_KNOWLEDGE_K,
  ).map((hit) => hit.id);
  const knowledgeIds = new Set(knowledgeHits);
  return {
    evidence: items.filter((item) => chosen.has(item.id)),
    knowledge: knowledge.filter((chunk) => knowledgeIds.has(chunk.id)),
    query,
  };
}

/**
 * A relevant hunk that shares no query terms, surrounded by short documents that repeat the query.
 * Pinning keeps the hunk. BM25 alone does not.
 */
export function crowdOutRelevantHunk(): {
  relevantId: string;
  assignment: string;
  distractors: number;
  k: number;
  pinnedRetrievesRelevant: boolean;
  unpinnedRetrievesRelevant: boolean;
} {
  const assignment = 'PORT=7171';
  const relevant: EvidenceItem = {
    id: 'E900',
    kind: 'conflict',
    label: 'the',
    text: `${assignment}\nPORT=7172`,
    source: 'snapshot.unmergedFiles[billing.env].conflictBlocks[0]',
    untrusted: true,
  };
  const query = 'merge conflict MERGE_HEAD unmerged conflict markers complete abort risk deployment configuration';
  const distractors: EvidenceItem[] = Array.from({ length: 24 }, (_, index) => ({
    id: `E${index + 1}`,
    kind: 'commit',
    label: `Noise ${index + 1}`,
    text: `${query} note ${index + 1}`,
    source: `snapshot.recentLog[${index}]`,
    untrusted: true,
  }));
  const items = [relevant, ...distractors];
  const pinned = selectRagContext(items, []);
  const unpinned = selectRagContext(items, [], { pinConflicts: false });
  return {
    relevantId: relevant.id,
    assignment,
    distractors: distractors.length,
    k: RAG_EVIDENCE_K,
    pinnedRetrievesRelevant: pinned.evidence.some((item) => item.id === relevant.id),
    unpinnedRetrievesRelevant: unpinned.evidence.some((item) => item.id === relevant.id),
  };
}
