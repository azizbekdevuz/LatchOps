# LatchOps final-submission audit · 2026-12-07

[한국어](./SUBMISSION_AUDIT_2026-12-07.md)

This records the preflight stage. The subsequent live results, offline replay, and new release checks are in the [premium campaign report](./PREMIUM_CAMPAIGN_2026-12-07.en.md).

The local recovery demonstration is verified. Final submission is not ready to sign off as complete. The premium comparison did not run, model quality targets are not established, the web production build did not finish, and the original proposal and grading rubric were not found in the repository. This audit uses the requirements transcribed in the [existing report](./FINAL_REPORT_KO.en.md) and [submission checklist](./SUBMISSION_CHECKLIST_KO.en.md).

## Premium inference and budget

The [frozen dry run](./results/benchmarks/experiment-56e0331e-d489-4047-92f7-d3d49f310f78.json) planned S03 and S10 in direct mode on both architectures for both models. No model was substituted. Each pair shares the same redacted Git evidence.

| Model | Planned | Standard USD per million input / output tokens | Projected reservation | Dispatched |
|---|---:|---:|---:|---:|
| claude-opus-5-5 | 4 | $4 / $20 | $0.643552 | 0 |
| gpt-6.2-astra | 4 | $8 / $40 | $1.289920 | 0 |

Total projected **$1.933472**, within the $4 reservation ceiling. Actual reservations and charges were **$0**. The $5 authorization remains unused. Both APIs document structured output and 128K maximum output. Opus has a 1M context and Astra a 1.05M context. Astra's frozen requests are below its 272K long-context price threshold. The plan uses low-effort thinking/reasoning and a 4,096-token limit including billed reasoning. Rate limits depend on account tier, which was not verified. OpenAI can report reasoning tokens. Claude thinking summaries do not establish billed thinking token counts. [Opus model card](https://platform.claude.com/docs/en/models/opus-5-5/overview) · [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) · [Claude rate limits](https://platform.claude.com/docs/en/api/rate-limits) · [Astra model card](https://developers.openai.com/api/docs/models/gpt-6.2-astra)

Root credentials were found by name, with the corrected Anthropic spelling taking precedence. Authentication was not exercised by inference. No evidence tied the credentials to enforced remaining caps. Anthropic workspace caps require a non-default workspace and account access. OpenAI documents enforcement propagation delay even for hard limits. The standalone runner requires a separate account-level verifier for paid campaigns. Its legacy confirmation flag cannot unlock them. The campaign journal records reservations before dispatch and keeps them across invocations. Unknown or unsettled usage blocks continuation. [Anthropic workspace controls](https://support.claude.com/en/articles/9796807-create-and-manage-workspaces-in-the-claude-console) · [OpenAI hard limits](https://developers.openai.com/api/docs/guides/spend-limits)

## Historical internal evidence audit

- The [December 6 live pilot](./results/benchmarks/experiment-138f16ae-64c1-47c0-9e7b-7e0247e4473d.json) produced four schema-valid responses and 0/4 original acceptances at $0.008371921 estimated cost. The [corrected replay](./results/benchmarks/revalidation-138f16ae-64c1-47c0-9e7b-7e0247e4473d.json) accepted S03 and S10 v3, and continued to reject both structured outputs. The eligible-reference revision remains untested by live inference.
- Internal evidence comparison confirmed S03's ours/theirs amount values, 5000/2500, and three S10 incoming unknowns. The structured outputs used incompatible source types for several risks, uncertainties, and decisions. The archive does not decide which side to keep. Generic prose about aborting a merge should not be read as a guarantee of restoring unrelated changes.
- Of the matched archived GPT-OSS calls, v3 is the stronger candidate for the next evaluation at 2/2 corrected acceptances versus 0/2. That small offline result does not identify a best premium model or justify changing the production default. No independent human study was conducted.

## Requirements-to-evidence matrix

| Requirement | Evidence | Status |
|---|---|---|
| At least 15 reproducible scenarios and matching deterministic verdicts | 44 Review E2E checks, including S01–S21. Frozen deterministic report records 21/21 expected verdicts. | Verified on local fixtures |
| Git capture, classification and recovery | State-engine 46/46 and recovery-engine 73/73. Windows canonicalization fix passed both nested-directory and real linked-worktree tests. | Verified in this checkout |
| Redaction, prompt-injection boundaries, incomplete evidence and malformed output | S05, S06, S19, and S21 plus review tests. Frozen seeded-secret test reported 0/3 leaks with Review. | Verified for tested controls |
| Consent, four-eyes approval, execution isolation and unauthorized execution | S12–S18 and lifecycle checks. Deterministic fixtures record 0 unauthorized executions. Lost results are recorded without repeating Git commands. | Verified for the local workflow |
| Merge alternatives, verification and undo descriptions | Complete and abort scenarios, deterministic verdict tests, and recovery lifecycle. Manual recovery remains necessary for uncertain outcomes. | Verified on the covered paths |
| At least 80% accepted explanations and at most 10% unsupported key claims | Historical pilot replay is 2/4. Premium matrix and wider live comparisons were blocked. | Targets not established |
| Developer explanation quality | Verified differences and cited hunk summary come before naturally sorted detail. Unknown values remain unknown. Broader risk and decision usefulness still needs live review. | Renderer verified; usefulness pending |
| Release checks | 296 web unit tests, 29 CLI tests using an offline TypeScript launcher, workspace typechecks, package builds, both Prisma client generations, and repository lint passed. The production build is blocked by Google Fonts DNS. All 59 PostgreSQL integration tests were skipped without a database URL. A disposable local database started on retry, but client connections were denied by the sandbox (EACCES), so the integration suite remains unverified. | Incomplete |
| Submission documents and demo | Existing Korean report and checklist are present. Original rubric, proposal, final cover sheet, and required recording were not verified. | Incomplete |

## Unexecuted broader live plan

After clearing the hard-cap gate, score the matched premium pairs on correctness, uncertainty, omissions, and usefulness before choosing a model/pipeline. In the same campaign, plan S01, S05, S06, S07, S09 and S21 in this order, direct and RAG, 12 total requests at 4,096 output tokens before filtering. Keep complete scenario pairs that fit the remaining campaign ceiling. This covers ordinary config, redaction, injection, Korean prose, markerless conflicts, and evidence ceilings. Keep approval-only cases in deterministic verification. No broader live results are available.

## Reproduction

Use Node 20.12+ for the standalone dotenv parser. From the repository root:

~~~powershell
Set-Location apps/web
$env:REVIEW_EXPERIMENT_CONFIG = 'scripts/review/experiment.premium.json'
Remove-Item Env:REVIEW_EXPERIMENT_LIVE, Env:REVIEW_EXPERIMENT_CAPS_CONFIRMED -ErrorAction SilentlyContinue
node node_modules/vitest/vitest.mjs run --config vitest.review.config.ts scripts/review/benchmark-providers.eval.ts
~~~

Leave secret files outside the submission. Resolve the production build and requirement-document gaps, verify the exact provider limits and run the blocked premium pairs, then prepare the required demo and handoff materials against the original course instructions.
