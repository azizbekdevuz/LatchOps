# LatchOps Recovery Review — Architecture

[한국어](./ARCHITECTURE.md)

> The incident type is `merge_conflict`. The Review API and recovery execution are restricted to loopback, and review records are stored in local SQLite. The flowchart below shows the default Ollama path.
> Notation: **[Existing]** identifies reused modules; **[New]** identifies modules added for Recovery Review. The capabilities table below documents the added safeguards for state capture and planning.

## 1. System Overview

Claude Opus 5.5 is optional. When the user consents to send the current evidence snapshot to the selected model and clicks Generate, the server first reserves the cost and then sends only the permitted evidence to Anthropic. The structured response goes through the same local validation as an Ollama response. If the request is blocked or the response fails validation, the user can still view local evidence and inspection steps. Recovery approval and execution are independent of this explanation path. [Claude setup and cost limits](../../README.en.md#optional-hosted-claude-for-local-review)

```mermaid
flowchart LR
  subgraph Existing["Existing LatchOps engines"]
    CLI["apps/cli<br/>snapshot / diagnose / plan<br/>(read-only)"]
    SE["packages/state-engine<br/>captureSnapshot → computeRepoSignals"]
    RE["packages/recovery-engine<br/>generateRecoveryPlan / verifyRecovery"]
    SC["packages/schema<br/>SnapshotV1 · RepoSignalsV1 · RecoveryPlanV1 (Zod)"]
    HS["apps/web/src/lib/isolation<br/>isExecutablePlanCommand · decideVerdict<br/>isolatedGitEnv · captureSnapshotFromWorkspace"]
  end

  subgraph New["New Recovery Review (apps/web)"]
    UI["/review, /review/[id]<br/>Next.js App Router UI"]
    API["/api/review/*<br/>localhost-only Route Handlers"]
    SVC["lib/review/service.ts<br/>Use case orchestration"]
    EV["evidence.ts + redact.ts<br/>Numbered evidence · secret redaction · hashes"]
    RAG["runtime-explanation.ts + retrieval.ts<br/>Direct / BM25 · allowed evidence"]
    FACT["structured-facts.ts<br/>Structured facts, source spans, redacted and unknown states"]
    LLM["llm.ts<br/>Loopback Ollama after consent · JSON contract"]
    VAL["structured-pipeline.ts<br/>Citation validation · deterministic rendering · inspection guidance"]
    AUTH["authorize.ts<br/>Deterministic execution authorization"]
    ISO["isolated.ts<br/>Replay and execution in a temporary repository"]
    AUD["audit.ts<br/>Hash-chained audit log"]
    DB[("SQLite<br/>prisma/review.prisma")]
  end

  CLI -- "snapshot JSON (import)" --> API
  UI --> API --> SVC
  SVC --> EV
  EV --> SE & RE
  SVC --> RAG --> FACT --> LLM --> VAL
  FACT --> VAL
  SVC --> AUTH --> ISO
  ISO --> HS
  ISO --> RE
  SVC --> AUD --> DB
  SVC --> DB
  SE & RE --> SC
```

Three principles guide the design:

1. **Evidence comes first**: Every judgment is based on snapshots, signals, and plans from the existing deterministic engines. The LLM only *explains* this evidence.
2. **Display explanations only when supported by evidence**: The server validates fact IDs by category in evidence-v2 responses and renders original values and excerpts from the evidence. Structured evidence and inspection steps remain available if there is no model or if its response is rejected. Runbooks are separate UI reference material.
3. **Execute only after explicit human approval and deterministic authorization**: Execution commands come only from the deterministic plan. Model output is not an input to the authorization function.

## 2. Request Flow (Evidence → Explanation → Approval → Isolated Execution)

```mermaid
sequenceDiagram
  autonumber
  actor R as Requester (requester)
  actor A as Approver (approver)
  participant S as service.ts
  participant E as state/recovery engine [Existing]
  participant M as Local Ollama
  participant V as structured-pipeline.ts
  participant Z as authorize.ts
  participant I as Temporary Git repository

  R->>S: Open scenario / import CLI snapshot
  S->>E: captureSnapshot · computeRepoSignals · generateRecoveryPlan
  S->>S: buildEvidence (E1..En) · redact · rescan · evidenceHash · planFingerprint
  S-->>R: Evidence snapshot (+ audit event)
  R->>S: Consent — bound to evidenceHash + provider
  R->>S: Request explanation (mode = rag | direct)
  S->>S: Rescan prompt for secrets (if found, 422 and no model call)
  S->>M: system + allowed structured facts (temperature 0, seed 7)
  M-->>S: JSON
  S->>V: Check local schema and per-category citations to current evidence
  V-->>S: Accepted or withheld + deterministic evidence view
  A->>S: Approve or reject (one alternative + reason, four-eyes rule, 30-minute TTL)
  R->>S: Request isolated execution
  S->>I: Replay same scenario in new temporary repository → recapture state → recompute hash
  S->>Z: authorizeExecution(decision, hash, fingerprint, coverage, denylist)
  alt Authorized
    S->>I: Execute only the plan commands for the approved alternative (no remote, no push)
    S->>E: verifyRecovery → decideVerdict
    S-->>R: VERIFIED | FAILED
  else Denied
    S-->>R: BLOCKED + list of reasons
  end
```

## 3. Execution Policy (Rules Referenced by K10)

`authorizeExecution()` in `authorize.ts` is a pure function. It returns `allowed=true` only if **all** conditions below are met. If any condition fails, the reasons are accumulated and the command list is empty.

| # | Condition | Example reason if not met |
|---|---|---|
| 1 | The actor has the `requester` or `approver` role | `role "viewer" cannot execute` |
| 2 | The incident type is `merge_conflict` | `incident type … is out of scope` |
| 3 | The source is `scenario` (can be replayed in isolation). CLI imports cannot be executed | `no isolated replay is available for imported snapshots` |
| 4 | Approval is single-use | `this approval was already used for an execution` |
| 5 | The latest decision is `approve`, made by an `approver` who is not the requester | `latest decision is a rejection` / `four-eyes rule` |
| 6 | No more than 30 minutes have elapsed since approval | `approval expired` |
| 7 | The evidenceHash/planHash referenced by the approval match the stored snapshot | `approval refers to different evidence` |
| 8 | The recomputed fingerprint of the stored plan matches the fingerprint at approval (detects database tampering) | `stored plan does not match the approved plan fingerprint (tampered)` |
| 9 | The hash of the state recaptured just before execution matches the hash at approval | `repository state changed since approval (stale evidence)` |
| 10 | The capture includes all unmerged paths and conflict blocks (limits: 20 files, 8 blocks) | `conflict evidence incomplete: plan covers N of M unmerged paths` |
| 11 | The requested alternative matches the approved alternative and is in the plan | `approved alternative is …, requested …` |
| 12 | All plan commands pass the denylist check (`push`, `fetch`, `clean`, `reset`, `checkout`, `--force`, `--hard`, `--exec*`, etc.) | `git push is never allowed` |
| 13 | Only plan commands that pass the existing `isExecutablePlanCommand` allowlist actually run | (Commands outside the allowlist are excluded from the execution list) |

Additional safeguards:

- Before execution, `isolated.ts` verifies that `git remote` is empty. It operates only under the system temporary directory (with a path containment check) and blocks global Git configuration using `isolatedGitEnv()`.
- A resolution file write is labeled as a fixed scenario resolution provided by a human, not as model output.
- Before `git add`, the system checks for conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`). It stops and returns **FAILED** if any remain (S04).
- Only the existing `verifyRecovery` and `decideVerdict` determine the verdict (VERIFIED/FAILED). Explanation text does not enter into the verdict.

### 2.1 Execution Attempt Lifecycle

Isolated execution does not immediately turn a single approval into `executed`. One `ExecutionAttempt` row tracks the state.

| State | Meaning | Run again with the same approval? |
|---|---|---|
| `reserved` | A reservation exists, but the Git command flag has not been set | Reverts to the previous status if the owning process does not update its heartbeat within 45 seconds |
| `running` | `commandsStarted` has been committed. Git may run from this point on | No |
| `succeeded` / `failed` | The result was recorded. The verdict is VERIFIED or FAILED | No |
| `blocked` | Authorization was denied before commands ran, or the pre-command reservation was abandoned | A new attempt is possible if the conditions are met again |
| `uncertain` | There is no result after the flag was set. Commands are not rerun | No. New evidence and new approval are required |

`commandsStarted` is committed before the call to `executeAuthorized` and carries an `ownerToken`. Only the owning process updates the heartbeat every 10 seconds. Reconciliation can update an attempt to a terminal state only if, at the time of the update, `heartbeatAt` is more than 45 seconds old or more than 10 minutes have elapsed since commands started. If the heartbeat is updated after the read, the row is left unchanged. The result row is written only after a compare-and-set with the same `ownerToken` succeeds. If the deadline expires or ownership is lost, the system signals the running Git process to stop, and the runner sends SIGTERM followed by SIGKILL. It does not assume that child processes always exit as well; if side effects cannot be confirmed, the attempt is `uncertain`. A read reconciles only the incident being read. Git and SQLite do not share a transaction, so execution is not guaranteed to occur exactly once.

## 4. Evidence Snapshots and Secret Handling

```mermaid
flowchart TB
  A["SnapshotV1 (existing state-engine)"] --> B["computeRepoSignals / generateRecoveryPlan (existing)"]
  B --> C["buildEvidence (new)<br/>E1 classification · E2 in-progress operation · E3 merge message · E4 branch · E5 worktree<br/>(+ coverage gaps) · conflict blocks · commits · reflog · plan summary · alternatives"]
  C --> D["redactText: private key · AWS · GitHub · Slack · sk- · Google · JWT · URL credentials · Bearer · KEY=VALUE secrets · email · home directory paths"]
  D --> E["detectSecrets rescan → verifiedClean"]
  E --> F["canonicalJson → sha256 = evidenceHash"]
  F --> G["Consent is bound to evidenceHash + provider"]
  G --> H["Run detectSecrets once more immediately after building the prompt → reject the model call if any secrets are found (422)"]
```

- Conflict blocks are truncated to 600 characters per side (ours/theirs), and the truncation is noted in `truncationNotes`.
- Commit messages, file contents, and merge messages are marked `untrusted: true` and labeled “untrusted repository text” in the prompt as a precaution against prompt injection (S06).

## 5. Explanation Generation: RAG vs. Direct Injection

| Item | Direct injection (direct) | RAG (pinned + BM25) |
|---|---|---|
| Evidence | All E# items | Pinned core items (kind is classification, operation, branch, worktree, conflict, plan, or alternative), plus the top six remaining items (commits and reflog) by BM25 |
| Runbook | All K1–K12 items | Top three by BM25. No documents are inserted using an answer key |
| Query | None | Fixed query terms + worktree text + conflict labels. Values or key names parsed from conflict blocks are excluded from the query |
| Fact table | `extractFacts` does the same preprocessing for both modes. The prompt only contains facts from evidence included by that mode | Assigned values from E# items that were not retrieved are absent from the fact table |
| Advantage | No risk of retrieval omissions | Fewer tokens and lower latency as context grows (long histories, many files) |
| Risk | More latency and higher costs with long contexts; information can be lost in the middle | Retrieval omissions can leave insufficient evidence, causing the validator to reject the response |

Both modes must pass the same validator. A retrieval omission therefore results in rejection or withholding, not an unsupported claim (fail-closed). See `EVALUATION_KO.md` for measurements.

## 6. Validator (Fail-Closed)

`validateExplanation(raw, ctx)` checks the following in order:

1. Parse JSON. Reject on failure.
2. Normalize only string-encoded scalars (`"null"`, `"true"/"false"` in a claim's `key`, and `"1"` in `schemaVersion`) and record the changes in `normalizations`. Do not change the content text.
3. Check the Zod schema (`ExplanationOutputSchema`; `schemaVersion` is optional and must be 1 if present). Reject on failure.
4. Prohibited content: dangerous Git commands; imperative Git text not in the plan; shell commands; verdict claims such as “VERIFIED,” “safe,” “approved,” or “ready to push” (except when negated); claims that review is unnecessary; an opening sentence that repeats repository instructions as the model's own instructions; and a recommendation for an alternative not in the plan. Reject if any is present.
5. For each claim, check that citation IDs exist in the actual context, that repository-state or core claims cite E# evidence, and that paths, OIDs, `KEY=VALUE` pairs, configuration keys, and numbers in the claim appear in the cited item text. Instruction lines are excluded from the evidence. When there is a conflict hunk, `KEY=VALUE` must match ours/theirs in the cited conflict. Reject swapped sides, values attributed to a different path, or spans that merely contain a token from the source string. The span must exactly match `<E#> <source>`. Reject if `basis=unknown` and confidence is high.
6. Accept only if the schema is valid, there is no prohibited content, there is at least one core claim and no unsupported core claims, there is no unknown+high combination, and there are no structured assignment or span mismatches. Simple token mismatches in non-core claims are warnings. Swapped sides or path or span mismatches cause rejection regardless of whether a claim is core.

## 7. Data Model (SQLite, `apps/web/prisma/review.prisma`)

```mermaid
erDiagram
  ReviewIncident ||--o{ EvidenceSnapshotRecord : has
  ReviewIncident ||--o{ ConsentRecord : has
  ReviewIncident ||--o{ ExplanationRecord : has
  ReviewIncident ||--o{ DecisionRecord : has
  ReviewIncident ||--o{ ExecutionRecord : has
  ReviewIncident ||--o{ ExecutionAttempt : has
  ReviewIncident ||--o{ ReviewAuditEvent : has
  ReviewIncident { string id string source string scenarioId string incidentType string requestedBy string status }
  EvidenceSnapshotRecord { string evidenceHash string planHash text evidenceJson text planJson text signalsJson text redactionJson }
  ConsentRecord { string evidenceHash string provider string actorId datetime revokedAt }
  ExplanationRecord { string mode string model string status text outputJson text rawOutput text validationJson int promptTokens int outputTokens int latencyMs }
  DecisionRecord { string decision string selectedAlternativeId string actorId string actorRole string reason string evidenceHash string planHash datetime expiresAt }
  ExecutionRecord { string decisionId bool authorized text authJson string verdict text resultJson }
  ExecutionAttempt { string state bool commandsStarted string previousStatus datetime heartbeatAt string errorMessage }
  ReviewAuditEvent { int seq string action text payload string prevHash string hash }
```

- The existing product database (PostgreSQL, `prisma/schema.prisma`) is left untouched. Recovery Review uses a separate Prisma schema and client (`@prisma/review-client`).
- Audit log hash = `sha256(prevHash | incidentId | actorId | action | payload)`. `verifyAuditChain()` revalidates the chain whenever the detail screen is opened.

## 8. Trust Boundaries

```mermaid
flowchart LR
  subgraph Browser["Browser (localhost)"]
    U["Review UI<br/>x-review-actor token"]
  end
  subgraph Server["Next.js server (127.0.0.1)"]
    G["assertLocal: 403 if Host is not localhost<br/>(restriction lifted only when REVIEW_ALLOW_REMOTE=true)"]
    S["service + authorize (deterministic)"]
  end
  subgraph Local["Same machine"]
    O["Ollama 127.0.0.1:11434"]
    T["Disposable Git repository in the OS temporary directory"]
    D[("SQLite .review-data/review.db")]
  end
  U --> G --> S
  S -- "consent + redacted evidence only" --> O
  S -- "plan commands only" --> T
  S --> D
```

- Demo user tokens (such as `demo-requester-token`) are identifiers for the local demo, not an authentication system. They can be replaced using the `REVIEW_ACTORS` environment variable.
- No commands are run in the user's real repository. CLI snapshot imports are for review only.
