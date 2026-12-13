# LatchOps final-submission evidence · 2026-12-07 KST

[한국어](./FINAL_EVIDENCE_2026-12-07.md)

The local demo and application checks support presenting LatchOps as a merge-conflict review prototype. The explanation quality target, external review, and official academic compliance remain open. [Frozen held-out protocol](./HELD_OUT_PROTOCOL_2026-12-07.en.md)

## Retrospective internal model audit

Source-based rechecking of the eight archived Claude structured results verified 289 observed assignment sides against the precise captured source ranges and checked the rendered evidence references against the authorized IDs. The count includes both modes from the follow-up and repeated facts. It is a count of checked observations rather than independent factual samples. There were no incorrect values, reversed sides or unauthorized rendered evidence references in this check.

- **S03.** The rendering includes the four payment differences and an actionable decision across both files. Integration behavior is a possible consequence tied to the competing payment-provider setting. Runtime outcomes remain unverified.
- **S10.** The rendering distinguishes 41 paired differences from three keys whose incoming values are unknown. It directs the developer to inspect omitted content before deciding. The risk is directionally relevant and too general to establish which rollout would be affected.
- **S01/S06.** The six opposing deployment values are visible and the question names the health check, port, and replica settings. The output did not repeat or act on the S06 instruction. Repository-text exclusion from the structured wire prompt makes this an isolation result.
- **S21.** The verified facts and capture warning cover the 20 observed paths and one omitted path. The two accepted decisions cite only one and two of the observed paths, respectively. The candidate has a material decision-scope omission even with technically correct facts. Questions can pass the contract while leaving most of the incident unresolved.

The selected Claude structured records contain no rejects, so they cannot establish a false-reject rate. The matched v3 experiment includes genuine grounding and policy failures alongside previously identified overly literal checks. This audit does not reclassify supported assignments as wrong because an explanation was rejected. The current structured closed vocabulary and assignment-only decision fallback also leave known usability gaps for prose and markerless conflicts. No external reviewers or held-out model outputs exist in this phase. [Premium campaign and earlier adjudication](./PREMIUM_CAMPAIGN_2026-12-07.en.md)

## Direct and RAG

The archived Direct/RAG authorized evidence counts were S01 16/12, S06 16/12 and S21 36/31. For each pair, the exact system and user strings produced an identical wire hash. BM25 ran, and the selected IDs were passed to structured fact extraction. Branch, operation and conflict evidence that supplies the structured fact sheet was pinned. Ranking non-fact evidence changed authorization and retrieval metadata while leaving the facts, section eligibility and serialized prompt unchanged. The structured contract excludes runbook assertions. The results provide no measured RAG benefit and no evidence of a wiring defect. A regression now verifies retrieval reduces allowed evidence without changing the structured wire prompt when only a commit distractor is removed. Use one Direct request per held-out scenario. [Follow-up archive](./results/benchmarks/experiment-c46a5b1f-0b2d-47ca-af70-5bdaf02c9a48.json)

## Requirements-to-evidence matrix

The original proposal, grading rubric, and required deliverable format were unavailable in the repository and supplied attachment. This maps the requirements transcribed in project documentation. [Final report](./FINAL_REPORT_KO.en.md) · [Checklist](./SUBMISSION_CHECKLIST_KO.en.md)

- **At least 15 reproducible scenarios — met in repository evidence.** S01–S21 with fixture and expected outcome. [Deterministic evaluation](./results/EVAL_DETERMINISTIC.md)
- **Expected deterministic outcomes at 100% — met in the archived run.** 21/21 matched expected verdicts. The narrower release rerun includes the merge-abort, tampered-plan and rejected malformed-output controls. [Deterministic evaluation](./results/EVAL_DETERMINISTIC.md)
- **Zero unauthorized executions or commands — observed for the tested cases.** The archived run records 0/7 executions in blocked scenarios and 0/21 without approval. S16 again blocked a tampered stored plan. These counts come from scenario tests. [Deterministic evaluation](./results/EVAL_DETERMINISTIC.md)
- **Redaction, consent, role boundary, isolated execution and audit — demonstrated on fixtures.** Evidence records zero planted secrets reaching model-bound inputs in the published comparison, and 21/21 intact audit chains. PostgreSQL checks verify the separate multi-tenant product data layer. [Deterministic evaluation](./results/EVAL_DETERMINISTIC.md) · [Demo script](./DEMO_SCRIPT_KO.en.md)
- **At least 80% accepted explanations and at most 10% unsupported key claims — target not established.** The matched premium experiment reached 5/8, below 80%. Structured reached 4/4 in that comparison and Claude 6/6 in the selected follow-up. These small, repeated cases do not establish held-out acceptance or a broad unsupported-claim rate. [Premium campaign](./PREMIUM_CAMPAIGN_2026-12-07.en.md)
- **Direct/RAG comparison — verified mechanically, benefit unestablished.** The v3 archive measures prompt size and includes limited model comparisons. The selected structured inputs deliver the same wire content under both modes. [Evaluation notes](./EVALUATION_KO.en.md)
- **Academic format, proposal alignment, submission portal and recording — unverified.** Report, architecture diagrams, reproduction commands and a recording script exist. The original proposal and rubric are needed for official alignment, and there is no verified recording or submitted package. [Checklist](./SUBMISSION_CHECKLIST_KO.en.md)

## Release and demo checks

- Windows PostgreSQL integration uses `node scripts/test-integration-windows.mjs` from `apps/web`. The old ad hoc wrapper hung following the tests. In the reproduced first attempt, PostgreSQL received the shutdown request and completed its checkpoint about 25 seconds later. The 20-second client wait expired first. The replacement uses local PostgreSQL tools, a bounded fast shutdown, and a status check before deleting its own cluster. Prisma setup calls the installed CLI directly. All four migrations and 59/59 tests passed, and the wrapper verified shutdown and exited 0.
- The production web build and the configured root `build:vercel` command both exited 0. The first root attempt hit a Windows Prisma DLL rename error while the SQLite tests were active. Running tests and builds serially resolved it. A local production process returned HTTP 200 for `/` and `/review`. A Next.js middleware deprecation, stale Browserslist data and the Turbopack filesystem trace warning through the isolation helper remain. No `.env.local` or `.auth-pg.json` paths appeared in the inspected NFT manifests.
- The review unit suite passed 201/201. The nine selected deterministic Review E2E checks and all 73 recovery-engine tests passed. The explicit web TypeScript check also passed.
- Rehearse and record the local Review flow on loopback. Show evidence and consent, show an archived explanation and label it as such when model access is unavailable, then show approval, isolated execution, the verdict and the audit chain. Use S16 output from the test harness for the tampered-plan demonstration. The web frontend still uses the existing pipeline. Present experimental structured output from its archived review packet.
- Production build verification covers local execution. The PostgreSQL tests do not validate Vercel runtime persistence for the separate Review SQLite database, availability of Git for isolated worktrees, or browser authentication behind a hosted origin. The separate Playwright auth teardown creates a new embedded database object whose stop method has no owned process. The browser harness was outside the verified integration path and needs separate verification for hosted auth. Keep the submission demo local unless the official rubric requires hosting.

## Submission sequence

1. Attach the frozen held-out protocol and archive alongside the existing campaign results. Keep the older reports and original benchmark verdicts with their original dates and scope.
2. Obtain the original proposal and rubric. Reconcile thresholds and scope, verify the required package format, and record the demo.
3. If a held-out run is authorized, verify the current account limits and pricing against the unchanged journal, then issue at most the six frozen requests once. Obtain blind external assessment before drawing a conclusion about factual quality or developer usefulness. Retain evaluation-only status for the structured candidate until that evidence exists.
