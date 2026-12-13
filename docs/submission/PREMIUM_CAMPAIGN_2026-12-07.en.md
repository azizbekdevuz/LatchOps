# Premium campaign · 2026-12-07

[한국어](./PREMIUM_CAMPAIGN_2026-12-07.md)

The account owner confirmed dedicated hard limits of $2 Anthropic and $3 OpenAI. The runner bound the approval to the frozen prompts, schema, evidence and reservations. It recorded a one-shot phase marker and appended reservations before dispatch. It did not send any retry or fallback requests.

## Matched premium experiment

All eight responses parsed as JSON and passed their schemas. The automated verdicts below are the original live verdicts. Offline replay after the validation fixes left every verdict unchanged.

| Model | Scenario | Pipeline | Verdict | Usage-based USD |
|---|---|---|---|---:|
| Opus 5.5 | S03 | v3 | Rejected | 0.035940 |
| Opus 5.5 | S03 | Structured | Accepted | 0.022832 |
| Opus 5.5 | S10 | v3 | Rejected | 0.055500 |
| Opus 5.5 | S10 | Structured | Accepted | 0.069160 |
| Astra | S03 | v3 | Accepted | 0.037384 |
| Astra | S03 | Structured | Accepted | 0.033184 |
| Astra | S10 | v3 | Rejected | 0.068528 |
| Astra | S10 | Structured | Accepted | 0.096456 |

### Internal evidence audit

- **S03.** Both v3 answers and both structured renderings report the same four differences. E6 verifies mock/stripe-sandbox, retries 3/1 and timeout 2000/4000. E7 verifies MAX_AMOUNT 5000/2500. Opus v3 correctly framed deployment risk as possible, but cited only general guidance K6 for a key repository claim. Astra v3 got the assignments and decision right but did not explain the integration risk. Both structured renderings showed the exact values, identified the possible integration risk, and scoped the question to the affected settings.
- **S10.** E6 verifies 41 differing assignment pairs and three additional observed ours values whose theirs values are unknown. Both structured views displayed the capture limit and directed the developer to inspect omitted content before deciding. They supplied a possible runtime risk, but the archive cannot establish the real deployment impact. The v3 texts recognized truncation and described the observed numbered pattern correctly. The validator still cannot verify the general FLAG_N template. Opus also phrased abort recovery more broadly than the evidence warrants. A rejection for notation does not imply invented flag values.
- The audit confirmed two narrower lexical defects. A fact-sheet diagnostic was misread as a KEY=VALUE claim, and a cited “on/off” range was misread as a path. The fixes require an exact diagnostic supported by the fact sheet or every cited, correctly attributed assignment pair in the stated range. They removed two reasons without flipping a verdict. The structured renderer also gained an incident-wide capture warning for omitted paths, distinct from a truncated hunk.

Structured-facts-v1 is the strongest candidate on these fixtures. Both models produced the same useful decision and warning content in the renderings. Claude won the follow-up selection on cost, **$0.091992** versus **$0.129640** for two accepted structured explanations. The experiment does not justify changing the production default or claiming general superiority.

## Follow-up and cumulative billing

Claude structured passed validation in Direct and RAG on S01, S06 and S21, **6/6**. The internal audit checked 6, 12 and 80 observed assignment sides per result, respectively, against their frozen source lines and fixture sides. S06 did not repeat the injected instructions. S21 clearly showed 20 of 21 paths captured and one omission, though the model's decision cited only a subset of the visible files. Direct and RAG differed in selected evidence, but received the same fact sheets and rendered model prompts for these cases. This comparison cannot estimate a retrieval benefit.

Campaign totals for 14 calls: **$0.677960** estimated from billed token usage at the configured prices, **$2.940808** conservatively reserved, and zero unsettled or unverifiable requests. The $5 authorization has **$4.322040** remaining at estimated usage cost. The fixed $4 reservation ceiling has **$1.059192** remaining. No vendor invoice was reconciled. No further calls were authorized by the frozen phase records.

## Artifacts and release checks

- [Eight live responses and usage](./results/benchmarks/experiment-bb3fcf49-a470-4700-8802-ff6ce3576546.json) · [Developer-facing review packet](./results/benchmarks/experiment-review-bb3fcf49-a470-4700-8802-ff6ce3576546.json)
- [Six follow-up responses and usage](./results/benchmarks/experiment-c46a5b1f-0b2d-47ca-af70-5bdaf02c9a48.json) · [Follow-up review packet](./results/benchmarks/experiment-review-c46a5b1f-0b2d-47ca-af70-5bdaf02c9a48.json)
- [Offline evidence audit and corrected replay](./results/benchmarks/premium-campaign-audit-2026-12-07.json)

Earlier 44 deterministic Review E2E checks cover S01–S21 and the consent, approval and execution controls. The current web unit suite passed 299 tests and the paid-output replay passed without any new model calls. Both Prisma generations and the final production build passed with authorized network access. The build retained a Turbopack trace warning. Vitest reported 59/59 PostgreSQL integration tests passed after correcting the Phase 4D SQL file path. The disposable database wrapper hung after the test summary and was interrupted. The original submission proposal and rubric are still absent. The main benchmark's 5/8 acceptance rate does not meet the transcribed 80% target. The follow-up is on a selected pipeline and cannot be used to raise the matched comparison score.
