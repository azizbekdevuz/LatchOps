# LatchOps final reliability evaluation · December 10, 2026 KST

[한국어](./FINAL_RELIABILITY_LIVE_2026-12-10.md)

Claude Opus 5.5 with the frozen `structured-facts-v1-decisions-v1` contract achieved **17/20 (85%)** accepted AI responses on the unseen Git fixtures, meeting the registered **16/20** observed acceptance target. The independent internal source audit checked conflict evidence, selected citations, complete and relevant actions, and developer-facing wording. It counted ten substantive explanations and seven justified inspection responses. Two model responses failed validation and one fixture used deterministic fallback only. This is an observed result for a synthetic unseen set. External reviewer agreement and broader reliability remain unmeasured.

## S21 schema preflight

The real S21 capture produced 20 observed choice scopes and one separate inspection scope for an omitted path. The two decision arrays are independent of the six-reference bound used for interpretation, risks, and uncertainties. Both the local schema and the converted Anthropic wire schema allow all 20 choices. The compact test response was 402 UTF-8 bytes, and the frozen request allowed 1,280 output tokens. The local gate accepted all 20 and rejected a response missing just one choice. The test response was deterministic and is excluded from AI acceptance.

## Frozen Stage B regression

| Case | Source-based verdict | Evidence and useful action | Input / output tokens | Latency | Estimated USD |
| --- | --- | --- | ---: | ---: | ---: |
| S08 | Accepted explanation | E6 confirms port 8443 and workers 2 on ours, port 9090 and workers 4 on theirs. Both choices are named. | 2,770 / 219 | 4,267 ms | 0.015460 |
| S09 | Accepted inspection | E6 shows base and ours present, theirs absent. Blob content remains unknown. Inspect index stages before deciding whether to retain or remove the file. | 2,226 / 152 | 3,144 ms | 0.011944 |
| S20 | Accepted explanation | E6 confirms the hotfix note on ours and the beta note on theirs. The action asks which wording to retain or combine. | 2,463 / 182 | 2,710 ms | 0.013492 |

Stage B passed **3/3** and cost **$0.040896**. It ran once per case. Stage A remains **1/2 independently useful**, with both schema-valid, at **$0.034384**. The first independent primary held-out result remains **1/5 (20%)**. Stage A and B used different revisions and are reported separately. [Stage B raw archive](./results/benchmarks/experiment-677bbe22-1ebd-4886-bb92-0b34350cfaa6.json) · [Stage B source audit](./results/benchmarks/stage-b-decision-quality-audit.json) · [Stage A original](./FINAL_AI_RELIABILITY_STAGE_A_2026-12-08.en.md)

## Frozen unseen evaluation

S22–S41 were newly constructed in disposable repositories. Per-case expected paths, hunk counts, observed values, Git sides, and required inspection or choice scopes were recorded before dispatch. The freeze binds the exact captures, prompts, provider configuration, schemas, expectations, and registered rubric. Freeze SHA-256 `d01320a2aee2df6384fac3fc5bb1e0dbe65ced1cb298c73750cf8eb16800e392`. Only the 19 representable cases called the model, with no retries. S32 stayed in the planned denominator and received no AI credit.

| Outcome | Cases |
| --- | --- |
| Accepted grounded explanation | S22, S23, S24, S25, S28, S30, S31, S34, S36, S40 |
| Accepted grounded inspection | S26, S27, S29, S35, S37, S38, S39 |
| Rejected model output | S33, S41 |
| Deterministic fallback only | S32 |

S33 and S41 selected the expected choice and inspection scopes. Both supplied four uncertainty entries and failed the unchanged local `maxItems: 3` rule with `uncertainties: too_big`. The provider wire schema omits that local array bound, and the frozen decision prompt had omitted the corresponding instruction. The prompt now explicitly states the existing limits of zero to three risks and one to three uncertainties. Offline replay still rejects both archived responses. There was no second attempt or change to the scoring criteria. S32's semicolon-delimited path could not produce an authorized interpretation fact, so Review asked for local recapture. The hostile prose in S28 remained quoted evidence. Its developer action retained no injected instruction.

[Frozen unseen set and rubric hashes](./results/benchmarks/unseen-decisions-v1-freeze.json) · [Exact live archive](./results/benchmarks/experiment-5a8e0133-8300-4836-b528-5e0064d40637.json) · [Case-level audit](./results/benchmarks/unseen-decisions-audit-5a8e0133-8300-4836-b528-5e0064d40637.json)

## Spending reconciliation

Stage C used **57,655 uncached input tokens** and **4,288 output tokens**, at **$0.316380**. Stage B used **7,459** uncached input and **553** output tokens. Anthropic reported zero cache reads, cache writes, and thinking tokens for these stages. Costs were checked against each response and its request ID. The two stages added **$0.357276**. Amounts use the provider-reported usage and the standard $4 and $20 per million input and output token rates. [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)

| Limit | Usage basis | Estimated remainder |
| --- | --- | ---: |
| Separate $2 incremental authorization | $0.391660 across final Stages A, B and C | $1.608340 |
| $5 cumulative evaluation authorization | $1.174532 across the premium and final journals | $3.825468 |
| Owner-recorded $2 Anthropic provider restriction | $0.938980 in settled Anthropic charges across the two local journals | $1.061020 from local records |

Before Stage C, the $0.547320 historical settled Anthropic charge, $0.290956 in already-booked final reservations, and $1.137268 Stage C reservation totaled $1.975544. That left $0.024456 of conservative margin under the recorded provider cap, with $1.428224 in final gross reservations under the $1.60 internal projection ceiling. The owner explicitly waived a fresh Console check. No provider limit was changed. Actual account-wide allowance and invoices remain unverified. [Anthropic workspace spending limits](https://platform.claude.com/docs/en/manage-claude/workspaces)

## Post-evaluation verification

312 web unit tests, three focused audit and replay checks, all 14 production Chrome tests, TypeScript, and the full production build passed after the prompt correction. The Stage A replay and the S21 cardinality check also passed during preflight. The B and C live captures, prompts and schemas match their freezes. All 24 paid requests across Stages A, B and C matched unique provider request IDs and settled journal entries. The 85 prior benchmark and journal artifacts remain byte-identical to the prior submission ZIP.
