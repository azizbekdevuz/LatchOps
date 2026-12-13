# Historical submission checklist

> Historical record. For current submission files and the final evaluation, start with the [submission index](./README.en.md).

[한국어](./SUBMISSION_CHECKLIST_KO.md)

`[x]` marks items verified in this repository; `[ ]` marks items the submitter still needs to check or complete.

## 1. Code and Execution

- [x] Reused the engines' existing classification and planning rules and recovery verification, and improved capture and staging. The CLI source was unchanged, and reusable web functions moved to `apps/web/src/lib/isolation`.
- [x] 2026-11-22: 161 web unit tests passed, 28 review E2E tests passed, all 21 deterministic evaluation scenarios passed, `tsc` exited 0, `pnpm lint` exited 0, 45 state-engine and 73 recovery-engine tests passed, and `next build` exited 0.
- [x] Scope unchanged: one incident type (`merge_conflict`), local-only, Next.js/TypeScript/Prisma.
- [x] Verified `/review` with `pnpm review:dev` after `pnpm review:setup` (open a scenario → consent → approve → run in isolation: VERIFIED, with an intact audit chain).
- [x] No automatic push/merge: before execution, verify that the isolated repository has no remotes. The denylist includes `push`, `fetch`, and `remote`, among others.
- [x] AI-generated commands cannot run: the authorization function does not take model output, and commands come only from the deterministic plan.
- [x] Type check passed (`apps/web`: `npx tsc --noEmit -p .`).
- [x] Recovery Review unit tests and E2E coverage for 21 scenarios. On 2026-11-22, 31 tests passed in `scenarios.e2e.test.ts` and 72 unit tests passed in `src/lib/review`.
- [x] Earlier run on 2026-11-24: 35 tests passed in `scenarios.e2e.test.ts` and 76 passed in `src/lib/review`.
- [x] 2026-11-24, after the heartbeat and compare-and-set changes: 41 tests passed in `scenarios.e2e.test.ts` (285.3s, including S01–S21), 78 passed in `src/lib/review`, and `tsc --noEmit` exited 0 in `apps/web`. This run did not rerun `next build` or the state-engine, recovery-engine, or CLI tests.
- [x] Web unit test, review E2E, package and CLI test, and lint results are recorded in `EVALUATION_KO.md` §5.3.

## 2. Evaluation and Research Integrity

- [x] At least 15 reproducible scenarios: 21 (`apps/web/src/lib/review/scenarios.ts`, with S21 testing the capture limit).
- [x] The harness generates the baseline vs. final measurements automatically (`results/EVAL_DETERMINISTIC.md`).
- [x] RAG vs. direct injection: character counts for all scenarios and four sample calls for S01/S10 (`results/EVAL_LLM_qwen2.5_3b-sample-S01_S10.md`). The full 11-scenario model comparison is unavailable. The 0/4 sample acceptance rate is not reported as a success.
- [x] Acceptance criteria are labeled as targets, and results are reported as measured, including missed targets.
- [x] The documentation states that no interviews, surveys, or user studies were conducted. The figures were not manipulated.
- [x] Only sources verified through their links are cited.

## 3. Documentation

- [x] Final report (Korean) `FINAL_REPORT_KO.md`
- [x] Existing vs. new feature matrix `FEATURE_MATRIX_KO.md`
- [x] Architecture diagram `ARCHITECTURE.md`
- [x] README and setup instructions (the “Recovery Review” section in the root `README.md` and this folder's `README.md`)
- [x] 21 demo scenarios and fixed model-output fixtures (`fixture-responses.ts`)
- [x] Recording script `DEMO_SCRIPT_KO.md`

## 4. Submitter Tasks

- [x] Browser demo instructions and environment variable examples. [Local demo](./LOCAL_DEMO.en.md)
- [x] Preserve the original held-out result of **1/5 (20%)** and the separate S11 pass. Keep evidence-v2 replay and fixture checks separate from new model results. [Original results](./HELD_OUT_EVALUATION_2026-12-07.en.md)
- [ ] Check against the original grading rubric and submission instructions. The original proposal, grading rubric, and official submission format could not be verified in the repository.
- [ ] Check that the wording of the goals and scope matches the six-page midterm proposal (the report follows the assignment requirements because the original proposal is not in the repository).
- [ ] Record the demo following `DEMO_SCRIPT_KO.md` (if model wait time is edited out on CPU, mark the cut with captions).
- [ ] If PDF/HWP is required, convert `FINAL_REPORT_KO.md` and export the Mermaid diagrams as images.
- [ ] Add a cover page (student ID, name, course, and instructor).
- [ ] Just before submitting, rerun `pnpm review:test` and `pnpm review:eval` to refresh the result files' dates (optional).
- [ ] Do not include `apps/web/.env.local` in the submission (it may contain tokens and is covered by `.gitignore`).
