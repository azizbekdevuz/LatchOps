# Existing vs. New Features

[한국어](./FEATURE_MATRIX_KO.md)

Following the instructor's feedback (“clearly distinguish existing modules from newly implemented modules”), this matrix uses Git history to classify the relevant modules as **existing** (reused, improved, moved, or reconfigured) or **new**.

## 1. Summary

| Category | Location | What changed |
|---|---|---|
| Existing · reused and improved | `packages/schema`, `packages/state-engine`, `packages/recovery-engine` | Improved Git index-stage handling, capture boundaries, and per-path staging; reused existing classification and recovery verification |
| Existing · reused | `apps/cli` | No code changes. Recovery Review imports the JSON output of `snapshot` |
| Existing · moved | `apps/web/src/lib/isolation` | Moved the allowlist, verdict logic, local Git environment, and workspace snapshot code without changing behavior |
| Existing · reused | Web product (dashboard, authentication, PostgreSQL Prisma schema, incident room) | Retained existing product routes and schemas |
| Existing · configuration only | `apps/web/next.config.js`, `auth.config.ts`, `Header.tsx`, `vitest.config.ts`, `package.json` (web and root) | Registered new public routes and navigation links, externalized a separate Prisma client, and added test configuration and scripts |
| New | `apps/web/src/lib/review/*`, `apps/web/src/app/review/*`, `apps/web/src/app/api/review/*`, `apps/web/prisma/review.prisma`, `apps/web/prisma/review-migrations/*`, `apps/web/scripts/review/*`, `apps/web/vitest.review.config.ts`, `docs/submission/*` | Recovery Review in full |

## 2. Feature Matrix

| Feature | Existing (at the midterm presentation) | New (final) | Implementation |
|---|---|---|---|
| Git state snapshot | ✅ `captureSnapshot` | Reused | `packages/state-engine` [existing] |
| State classification (`merge_conflict`, etc.) | ✅ `computeRepoSignals` | Reused | `packages/state-engine` [existing] |
| Deterministic recovery plan | ✅ `generateRecoveryPlan` | Reused | `packages/recovery-engine` [existing] |
| Recovery verification | ✅ `verifyRecovery` | Reused | `packages/recovery-engine` [existing] |
| VERIFIED/FAILED verdict | ✅ `decideVerdict` | Reused; added `BLOCKED` for authorization denials | `isolation/verdict.ts` [moved from existing code], `review/isolated.ts` [new] |
| Allowlist for executable commands | ✅ `isExecutablePlanCommand` (structural allowlist) | Reused and extended with a **denylist** (push/fetch/clean/reset/checkout/--force/--hard, etc.) | `isolation/commands.ts` [moved from existing code], `review/authorize.ts` [new] |
| Isolated execution environment | ✅ Local temporary directory | Uses only local temporary repositories, confirms they have no remotes, and fixes commit dates | `isolation/workspace.ts` [moved from existing code], `review/isolated.ts` [new] |
| Incident reproduction scenarios | 1 (checkout-service `deploy.env`) | **21** (13 repository scenarios + 8 safety controls) | `review/scenarios.ts` [new] |
| Evidence snapshot | Single JSON summary (`buildLegacyExplanationEvidence`) | **Numbered evidence items (E1..En)**, untrusted labels, truncation records, coverage-gap items, and a SHA-256 hash | `review/legacy-evidence.ts` [retained for the baseline], `review/evidence.ts` [new] |
| Secret redaction | Three `scrub()` regexes — **not applied to conflict bodies (ours/theirs)** | 13 rules applied to all evidence items, a verification pass (`verifiedClean`), and another check immediately before sending the prompt | `review/legacy-evidence.ts` [retains old rules], `review/redact.ts` [new] |
| Consent to send data to the model | None (called automatically when a key was present) | Consent and withdrawal bound to the evidence hash and provider; requests blocked without consent (409) | `review/service.ts` [new] |
| LLM explanation | Free-form explanation from a remote model | **Local Ollama evidence-v2**. Validates structured facts and citations by category; displays redactions, unknowns, and checks to perform | `review/runtime-explanation.ts`, `structured-pipeline.ts` |
| Evidence retrieval | None | Compares BM25 RAG (pinned core evidence + top 6 evidence items + top 3 runbook items) with direct injection | `review/retrieval.ts`, `knowledge.ts` [new] |
| Explanation validation | Format parsing + `scrub()` | Server-local schema and citation checks by category. On rejection, displays deterministic evidence and checks to perform. The previous validator is used to replay historical evaluations | `review/structured-pipeline.ts`, `validate.ts` |
| Human approval | None (clicking the button ran the plan immediately) | Roles (viewer/requester/approver), four-eyes principle, required reason, 30-minute TTL, single-use approval | `review/authorize.ts`, `service.ts` [new] |
| Execution authorization | Allowlist only | Deterministic authorization function with 13 conditions (including hash, fingerprint, recapture, and coverage) | `review/authorize.ts` [new] |
| Audit records | None | Hash-chained audit log with tamper detection | `review/audit.ts` [new] |
| Persistence | Existing product incidents are stored in PostgreSQL | SQLite: incidents, snapshots, consent, explanations, decisions, executions, and audit records | `prisma/review.prisma` [new] |
| CLI snapshot review | CLI `send` sent data to the web incident room | Imports JSON from CLI `snapshot` for review only (no execution) | `apps/cli` [existing], `review/service.ts#importCliSnapshot` [new] |
| Review UI | No dedicated Recovery Review screen | `/review` for the list, scenarios, and imports; `/review/[id]` for evidence, explanations, decisions, execution, and audit | `app/review/*` [new] |
| Evaluation | Unit tests | Baseline vs. final comparison across 21 scenarios. The LLM sample consists of four calls for S01 and S10; there is no full 11-scenario comparison | `scripts/review/evaluate.eval.ts` [new] |

## 3. Scope of Reuse and Changes

- The existing CLI and verification engine were reused. Engine changes addressed only identified capture and staging issues.
- The new rules were kept separate from the existing `scrub()` so the baseline would reproduce the old behavior. The function remains in `review/legacy-evidence.ts`, and the evaluation records its limitations (it does not scan conflict bodies or detect AWS keys, `ghp_` tokens, or URL credentials).
- The old snapshot limits of five unmerged files and three conflict blocks left evidence incomplete. The limits were raised to 20 files and eight blocks. Above either limit, the system records how many items were omitted and blocks execution (S21). The state engine and review capture use the same limits.
