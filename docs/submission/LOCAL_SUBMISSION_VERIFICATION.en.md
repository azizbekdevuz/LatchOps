# Local submission verification · December 8, 2026 KST

[한국어](./LOCAL_SUBMISSION_VERIFICATION.md)

## Runtime and safety

The earlier evidence-v2 revision was connected to the experimental runner, while the Review API still generated legacy prose and the UI expected the old shape. The live local route now sends authorized structured facts to a loopback Ollama endpoint after consent. The local validator checks category-specific IDs and the renderer reads values and quotations from the redacted capture. Redacted-but-observed values display as masked. Unsupported or unavailable values stay unknown. The app withholds invalid model output and retains deterministic inspection on screen.

A captured hunk, markerless path or coverage gap supports a grounded inspection decision. When no authorized conflict fact can satisfy the mandatory sections, the service records a local inspection outcome without calling the provider. Runtime model output cannot select a recovery alternative, grant approval, or issue Git commands. Absence of an index stage is not a requested deletion.

The model endpoint accepts only an HTTP loopback origin and cannot follow redirects. Review is disabled by default in production and stays disabled on Vercel. The local production launcher binds loopback and explicitly enables it. Built-in Review actors are local demonstration identities. Configured actor tokens are resolved by the server, and unauthenticated clients cannot list private Review incidents in that mode. Auth.js account login is separate.

Review executes only the approved, evidence-bound plan inside a temporary remote-free fixture. The marker guard, literal staging bounds and incomplete-capture authorization checks run independently of model behavior. Imported CLI snapshots are read-only. The Git oracle checks index records and exact parent commits independently of the application verdict. PostgreSQL and local Review SQLite use separate migrations.

An in-flight protected-page prefetch or session read could renew the Auth.js cookie after sign-out. Read responses now suppress cookie renewal while preserving expiration cookies. The browser regression also submits an invalid CSRF token and confirms that the rejected sign-out preserves the session.

## Verified locally

- The production launcher served `/review` and returned all 21 scenarios from `/api/review/meta` with the model unavailable.
- Chrome passed 13 production-build browser tests, including real sign-in and sign-out, grounded fixture output, rejection and consent revocation, explicit denial and approval, the marker guard, and importing a real CLI snapshot. The import left the original repository's HEAD and index unchanged.
- Web unit tests 308/308, CLI 29/29, state engine 47/47, recovery engine 75/75, and PostgreSQL integration 59/59. PostgreSQL applied all four migrations and shut down. Review backend E2E passed 45 cases plus one separately run inspection-without-transport regression. The backend verifies cancellation at the execution deadline and no replay after an interrupted Git command.
- TypeScript checks passed for web, CLI, schema and both engines. The production build passed. Build warnings cover the deprecated Next.js middleware file convention, stale Browserslist data and a Turbopack file-tracing warning. No private environment path appeared in the Next.js file-trace manifests checked.

## Evaluation scope

- Historical premium comparison **5/8**, selected structured follow-up **6/6**, held-out primary **1/5 (20%)**, and S11-derived challenge accepted separately. The held-out score is below the documented 80% target. Historical archives and verdicts are unchanged. [Held-out archive and interpretation](./HELD_OUT_EVALUATION_2026-12-07.en.md)
- All six raw held-out outputs retain their original verdicts in offline replay. Replaying an old answer cannot show how a model will answer the revised prompt. The four-case local smoke matrix reuses known failures and validates preparation only. It is not an independent benchmark. [Offline replay](./results/benchmarks/replay-held-out-evidence-v2-a758a73e-e996-48b0-ac15-b0bac474344c.json) · [Smoke configuration](../../apps/web/scripts/review/experiment.evidence-v2-smoke.json) · [Smoke dry run](./results/benchmarks/experiment-59389eae-a6bf-4307-8889-31a14f2bc7dc.json)
- Browser verification uses a deterministic local Ollama-protocol fixture. Private deployment, fresh model quality and external human usefulness judgments remain unverified. Rebase, cherry-pick and revert are exercised in engine tests and are outside executable Review scope. The isolated runner requires explicit file content and does not automate deletions. Redaction covers recognized patterns. Keep raw exported snapshots local.

## Package and academic status

The source ZIP contains setup, architecture, feature matrix, test fixtures, evaluation archives, and the demo walkthrough. It excludes local configuration secrets, databases, dependencies, and build or browser traces. Recreate it from the checkout with `pwsh -File docs/submission/package-local.ps1`. [Instructions and verification commands](./LOCAL_DEMO.en.md) · [Feature matrix](./FEATURE_MATRIX_KO.en.md) · [Submission checklist](./SUBMISSION_CHECKLIST_KO.en.md)

The repository and supplied attachment do not contain the original six-page proposal, official grading rubric, or required submission instructions and file format. Academic compliance cannot be verified. The walkthrough is reproducible. A demo video was not recorded in this run.
