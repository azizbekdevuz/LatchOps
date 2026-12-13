# Groq explanation evaluation — first attempts

[한국어](./EVAL_LLM_GROQ_22.md)

Generated from the saved batch `eval-batch-explanations.json` (`generatedAt` 2026-11-26T07:15:05.827Z). That file is frozen as `EVAL_BATCH_22CALLS.json` and `EVAL_BATCH_22CALLS.md`. The 12-call snapshot remains `EVAL_BATCH_FIRST_PASS.md`. The 16-call snapshot remains `EVAL_BATCH_16CALLS.md`. Neither was rewritten.

Model: `openai/gpt-oss-20b`. Settings, identical for direct and RAG: temperature 0, seed 7, max output tokens 4096, reasoning effort low, reasoning excluded from the response. Provider: Groq. No new model call was made for this report.

## Methodology

Twenty-one repository scenarios exist. Eleven have a distinct conflict fixture and were sent to the model in two modes, direct context and RAG: S01, S03, S05, S06, S07, S08, S09, S10, S11, S20, and S21. That is 22 calls.

Eight scenarios are deterministic control tests and were not sent: S12–S19. Two repeat the S01 conflict and were not sent again: S02 and S04. S14 withholds model consent. S19 checks fixed malformed outputs rather than a live explanation.

The headline score uses the earliest saved call for each scenario and mode. If direct and RAG were first run in different batches, each mode keeps its own earliest call. A later retry does not replace that call. The retry-adjusted figures below are the latest saved call for each mode. They are not the baseline.

Acceptance means the grounding validator returned `accepted` on a real Groq response. Schema failures and other provider failures stay in the acceptance denominator. They are excluded from the unsupported-key denominator, which counts only schema-valid output. A span-format failure means the span string was not exactly the evidence id plus its source. That is not, by itself, a false repository fact. The two other unsupported key claims are a separate grounding result. This report does not call the whole unsupported set hallucinations.

## First-attempt baseline

Targets were at least 80% accepted explanations and at most 10% unsupported key claims. Neither target is met.

| | Direct | RAG | Both |
|---|---:|---:|---:|
| Calls | 11 | 11 | 22 |
| Accepted | 3 (27.27%) | 3 (27.27%) | 6 (27.27%) |
| Schema failures | 2 | 5 | 7 |
| Other provider failures | 3 | 1 | 4 |
| Validation rejections | 3 | 2 | 5 |
| Span-format rejections | 1 | 2 | 3 |
| Other grounding rejections | 2 | 0 | 2 |
| Unsupported key claims | 7/28 (25.00%) | 8/21 (38.10%) | 15/49 (30.61%) |
| Of which span-format | 5 | 8 | 13 |
| Of which other grounding | 2 | 0 | 2 |
| Prompt tokens reported | 15770 | 9915 | 25685 |
| Output tokens reported | 3577 | 2886 | 6463 |
| Mean latency | 9234 ms | 16208 ms | 12404 ms |

Mean latency uses only calls that returned without a provider error: 6 direct and 5 RAG. Token sums add the counts Groq reported. A call that failed before a usage report adds nothing.

Direct and RAG accept the same share of first attempts. RAG spends more of its failures on schema rejection and has the higher unsupported-key rate among the outputs that did validate. Direct has both of the substantive grounding key claims and more non-schema provider failures, including rate limits.

The 13 span-format key claims are exact-string mismatches. The 2 other grounding key claims are the first S09 direct answer: key claims about the modify/delete choice and about staging before commit cited runbook items only, not an E# evidence item. One direct rejection is also marked grounding at call level because a non-key claim cited K16, which was not in that prompt. Its key claims are still in the span-format count, not in the 2.

## Latest outcome, including retries

These numbers are not the baseline. Two first-attempt failures later received an accepted retry, which moves acceptance from 6/22 to 8/22. One first-attempt grounding rejection was later replaced by a schema failure, which is why the latest table shows 0 other grounding key claims even though the first attempt had 2.

| | Direct | RAG | Both |
|---|---:|---:|---:|
| Accepted | 3/11 (27.27%) | 5/11 (45.45%) | 8/22 (36.36%) |
| Schema failures | 2 | 3 | 5 |
| Other provider failures | 2 | 1 | 3 |
| Validation rejections | 4 | 2 | 6 |
| Unsupported key claims | 13/33 (39.39%) | 7/23 (30.43%) | 20/56 (35.71%) |
| Span-format key claims | 13 | 7 | 20 |
| Other grounding key claims | 0 | 0 | 0 |
| Prompt tokens reported | 18375 | 13857 | 32232 |
| Output tokens reported | 4513 | 4249 | 8762 |
| Mean latency | 8853 ms | 13086 ms | 10970 ms |

The retry-adjusted acceptance rate is still below 80%, and the unsupported-key rate is still above 10%.

## Limitations

The scored set is 11 built-in conflict fixtures, not a sample of production repositories. Several calls never produced a validator result: 7 first attempts failed the provider schema, and 4 failed for another provider reason, including HTTP 429 rate limits. Those calls count as not accepted, and they are omitted from the unsupported-key rate.

The explanation schema is strict about required keys, array bounds, and citation length. Several schema failures are `missing_properties=claims` or too many citations. A schema failure is not evidence about factual accuracy.

The validator can reject a span that names the right evidence but not the exact source string, and it can reject a key claim that cites a relevant runbook item but no E# item. It can also miss a false statement that happens to use only tokens present in the cited text. No complete human adjudication of every claim was done for this run. The 13 span-format key claims should not be read as 13 confirmed factual errors, and the 2 grounding key claims should not be folded into that format count.

## Recommendations

These are not results from a further experiment.

Keep the official score on first attempts. Do not let a later accepted retry raise the baseline.

Report span-format mismatches separately from unsupported key claims that fail a citation, side, or value check. Decide whether to change the span rule only after a person reviews the 13 format cases and the 2 S09 grounding claims.

Reduce schema failures before interpreting the acceptance rate: the model often closes JSON without the required `claims` array, and some answers exceed a citation bound. A rate-limit stop should not be spent on calls that already have a first attempt.

A larger and less fixture-bound set would be needed before treating 27% acceptance or 31% unsupported key claims as a property of the model rather than of these 11 scenarios.

## Consistency checks

Recomputed from `scenarios[].attempts`, taking the earliest call of each mode, and compared with `firstPass` and `metrics` in the same JSON.

| Check | Result |
|---|---|
| Evaluable / control / duplicate | 11 / 8 / 2 |
| First-attempt calls | 22, and direct 11 + RAG 11 |
| First-attempt accepted, schema, other provider, rejections | 6 + 7 + 4 + 5 = 22 |
| First-attempt unsupported key claims | 7/28 + 8/21 = 15/49 |
| Span-format and other grounding key claims | 5 + 8 = 13, and 2 + 0 = 2 |
| First-attempt tokens and mean latency | 25685 / 6463 tokens, 12404 ms, equal to `firstPass` |
| Latest accepted and unsupported key claims | 3/11 + 5/11 = 8/22, and 13/33 + 7/23 = 20/56, equal to `metrics` |
| 12-call and 16-call snapshots | still 12 and 16 attempts |
| Targets on the first-attempt baseline | not met |
