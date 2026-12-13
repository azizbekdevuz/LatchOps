# Structured evidence revision · 2026-12-07 KST

[한국어](./STRUCTURED_EVIDENCE_REVISION_2026-12-07.md)

The frozen live result remains **1/5 (20%)** on the primary set, with a separate accepted S11-derived challenge. No additional model calls were made. The four primary rejects still reject on exact-output offline replay. Their evidence-only views are more useful after the revision. [Original live evaluation](./HELD_OUT_EVALUATION_2026-12-07.en.md) · [Separate six-output replay](./results/benchmarks/replay-held-out-evidence-v2-a758a73e-e996-48b0-ac15-b0bac474344c.json)

## Failure trace and offline replay

Git capture supplied redacted hunks for S05, S07 and S20, and a markerless path notice for S09. The old extractor recognized only a narrow assignment subset. It supplied no eligible interpretation or decision ID for those four fixtures. The wire schema allowed the empty arrays returned by Claude, and the local schema rejected them. The old deterministic fallback asked about assignments even when it showed none.

- **S05** stayed rejected. The revised parser displays the two observed sides of the database host and pool size from the original redacted evidence. It treats unrecognized or redacted profile values as unknown. It offers a scoped settings comparison with an explicit local inspection step for unknown values.
- **S07 and S20** stayed rejected. The revised fallback renders bounded Korean checkout-copy and Markdown excerpts in their exact captured side order, and asks which text to keep or combine.
- **S09** stayed rejected. The original archived path now renders with unknown stage and content states and an index inspection step. A fresh local fixture independently demonstrates base/stage 1 and ours/stage 2 present, theirs/stage 3 absent. These new observations were excluded from the historical replay.
- **S08** stayed accepted, with the same four checked assignment values.
- **S11-derived** stayed accepted. The final deterministic decision includes the clipped hunk and omitted unmerged paths, citing the distinct evidence for both. No claim is made about the content of the omitted paths.

## Revised contract and safety boundary

Enable the revision by setting `structuredPromptRevision` to `structured-facts-v1-evidence-v2`. The existing prompt revisions and their local contracts remain available. The revised request still uses the structured envelope with section-specific eligible IDs. It adds grounded text and evidence-inspection categories, including an inspection-only interpretation and decision when an actual hunk, markerless path or capture gap supports them. Missing evidence yields an explicit deterministic fallback. Empty, fabricated, duplicate, unauthorized and category-incompatible model references remain rejected. [Provider evaluation configuration](./PROVIDER_EXPERIMENT.en.md)

Text differences are limited to complete captured `.txt` and `.md` sides of at most three lines and 160 Unicode code points each. Side spans are half-open offsets into the retained redacted evidence. Raw excerpts and assignment values stay out of the revised wire prompt. The application renders the source-backed excerpts and values. This is marker-side evidence from the captured worktree. It does not establish complete file content or authenticate parent blob contents.

Markerless facts carry stage presence and their porcelain-v2 provenance. A missing or malformed stage record remains unknown. An explicit empty stage in a valid active-merge record supports absent at that index stage only. Neither state authorizes a keep/delete decision or supplies a blob. Capture omits binary and invalid UTF-8 hunk text. Repository input redaction happens before evidence clipping, and persisted Review command output is redacted before truncation. Pattern-based redaction remains limited to recognized sensitive patterns.

Recovery requires the existing human approval, exact evidence and plan fingerprints, and isolated replay. A missing conflict scope emits read-only diagnostics, incomplete plans are blocked, and staging uses explicit literal paths. The isolated runner requires the fixture to supply the exact paths being resolved and refuses to stage implicit deletions. Git index facts guide inspection only. [Git recovery oracle and separate evaluation design](./RECOVERY_ORACLE_EVALUATION.en.md)

## Interpretation limits

The six replay results measure local validation and rendering on already recorded responses. They do not measure whether a model presented with the revised prompt will choose the new categories, abstain usefully, or improve acceptance. Those questions require a separately authorized live evaluation with independent review. The earlier held-out denominator and verdicts remain unchanged.

## Verification completed December 8 KST

- Web unit tests passed **305/305**. State-engine tests passed **47/47** and recovery-engine tests passed **75/75**.
- All **44 Review scenario and service E2E tests** passed across two sessions. The first session recorded 24 passes before its output channel disconnected. The resumed run selected the remaining 20 tests and exited 0. The separate markerless Git oracle also passed with the expected index, no-op and merge-tree assertions.
- All three targeted offline replay suites passed. The original held-out archive hash and all six original verdicts were checked.
- TypeScript checks passed for schema, state engine, recovery engine, CLI and web. The configured production build exited 0. The existing Turbopack trace, middleware and Browserslist warnings remain. The inspected build trace manifests contained no `.env.local` or `.auth-pg.json` references.
