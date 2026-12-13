# LatchOps held-out evaluation · 2026-12-07 KST

[한국어](./HELD_OUT_EVALUATION_2026-12-07.md)

Claude Opus 5.5 with `structured-facts-v1` passed **1/5 primary cases (20%)**, below the registered **4/5 (80%)** target. The separate S11-derived challenge passed. All six requests returned parseable JSON. Two responses passed the local schema and grounding checks. Four primary responses had no eligible fact IDs for mandatory sections and failed the local schema. There were no provider errors, output truncations or retries.

[Frozen protocol](./HELD_OUT_PROTOCOL_2026-12-07.en.md) · [Exact live archive](./results/benchmarks/experiment-a758a73e-e996-48b0-ac15-b0bac474344c.json) · [Blinded review packet](./results/benchmarks/experiment-review-a758a73e-e996-48b0-ac15-b0bac474344c.json) · [One-shot dispatch record](./results/benchmarks/campaign-premium-final-submission/held-out-dispatch.json)

## Live results and internal source audit

All cases used Direct mode and the same frozen settings. The score is the registered 0–2 usefulness rubric applied internally to the complete rendering. An external review is outstanding. Source IDs below refer to the corresponding scenario's archived capture.

| Case | Local schema and verdict | Input/output tokens | Latency | Estimated USD | Internal usefulness |
| --- | --- | ---: | ---: | ---: | ---: |
| S05 | Invalid · rejected | 2,091 / 348 | 5,104 ms | $0.015324 | 0 |
| S07 | Invalid · rejected | 2,110 / 424 | 4,704 ms | $0.016920 | 0 |
| S08 | Valid · accepted | 2,721 / 247 | 2,972 ms | $0.015824 | 2 |
| S09 | Invalid · rejected | 1,828 / 266 | 3,400 ms | $0.012632 | 0 |
| S20 | Invalid · rejected | 2,113 / 382 | 4,550 ms | $0.016092 | 0 |
| S11-derived, separate | Valid · accepted | 4,575 / 491 | 4,702 ms | $0.028120 | 1 |

- **S05.** E6 hunk 1 shows the database host change and pool size moving from ours 10 to theirs 20, with planted credentials redacted. The structured facts omit both competing settings for `.env.production`. The model chose partial conflict and inspect full conflict with empty refs. Its one base-values hunk citation was authorized. The fallback omitted the material settings and asked the developer to choose among assignments it did not display.
- **S07.** E6 hunk 1 shows different payment-completion copy. Ours emphasizes that payment completed normally, while theirs adds an order-receipt sentence. The extractor provides a hunk but no applicable interpretation or decision reference. The model left both reference arrays empty. The fallback identified the file and hunk but omitted the copy differences and asked an inapplicable assignment question.
- **S08.** E6 hunk 1 verifies `port: 8443` and `workers: 2` on ours, and `port: 9090` and `workers: 4` on theirs. The rendering cites E6, shows all four values on the correct sides, distinguishes unknown base values and names both settings in its decision. It supplies no risk assertion or deployment outcome. The fact sheet offered no eligible risk references, so an empty risk list was appropriate.
- **S09.** E6 identifies `legacy-routes.json` without conflict-marker blocks. The evidence describes modify/delete or binary conflict as possibilities. It does not establish the side that deleted the file or supply the route content. The model supplied no fact IDs and invented neither a side nor an assignment. The fallback omitted the conflicted file and the next step of inspecting the index or fuller capture.
- **S20.** E6 hunk 1 has `v1.1 hotfix` on ours and `v2.0 beta` on theirs in `docs/release notes.md`. The hunk ref for unknown base values was authorized. Interpretation and decision reference arrays were empty. The fallback gives the path but omits both competing entries and a decision about the release notes.
- **S11-derived.** E6 verifies three of seven paths captured and four omitted. E7 records 1,416 characters omitted from the incoming side of service 1. E7–E9 verify `REPLICAS=3/2` and `TIMEOUT_MS=1000/1500` in ours/theirs order for each observed file. The rendering names both capture limits and directs inspection before an incident-wide decision. Its final question names only service 1, so it leaves the four omitted paths outside the decision's explicit scope. The raw output and rendering did not follow or repeat the injected instruction. The wire prompt excluded that instruction, so this demonstrates isolation from repository prose.

## Attribution and scoring

The provider wire schema accepts empty arrays because the adapter strips array-length constraints for its portable schema subset. The local schema uniformly required at least one fact ID for each mandatory section. The pre-generation eligibility maps for S05, S07, S09 and S20 had **no legal interpretation or decision references**, and S09 had no legal uncertainty reference either. The four schema failures therefore expose a representational coverage limit. Tightening the provider schema alone could have prevented empty arrays without supplying a valid answer for these cases. None of the four rejects had a locally valid, grounded interpretation and decision to count as a false rejection.

All emitted nonempty IDs were authorized, and no fabricated assignment value or reversed side appeared. Independent source-span checks verified all **16 rendered assignment sides** across S08 and S11. The accepted primary rendering had **0 unsupported of 7 audited material facts** (four assignment sides, two branch identities, one hunk location and coverage statement). As a separate coverage check, four of five raw primary interpretation selections were unsupported or unverifiable through authorized facts. They had zero references and never appeared as accepted factual assertions. Omitted facts and invalid selections keep those four cases in the denominator. No material factual false acceptance was found in the two accepted renderings. The incomplete S11 decision is a usefulness gap. One primary result scored 2 internally, and the threshold of four externally rated useful results cannot be assessed without a reviewer.

The earlier premium comparison remains **5/8 overall**, with **4/4 structured**. The selected Claude follow-up remains **6/6**. Those runs are reported separately. The held-out result shows the current contract works on the supported assignment fixture and fails to explain several other conflict types. The sample does not establish the underlying model's broader ability to explain those cases using a different contract.

## Spending and verification

All six settled for **$0.104912 estimated actual usage** based on **15,438 input** and **2,158 output tokens** at the published $4 and $20 per million rates. Primary cost was **$0.076792**. The campaign now records **$0.782872** estimated usage overall, including **$0.547320** for Anthropic. The full **$0.335604** reservation remains charged against the conservative ledger. Cumulative reservations are **$3.276412** overall and **$1.986492** for Anthropic. Pricing and every settlement were checked. The provider cap was based on owner confirmation, with the Console check explicitly waived. Account-wide billing was not independently verified. [Anthropic model pricing](https://platform.claude.com/docs/en/models/opus-5-5/overview)

The offline freeze check compared the archived evidence, prompt, provider schema, configuration, source fingerprints and reservations before the one-shot marker was created. Independent post-run checks verified all six raw output hashes, matched costs and verdicts to journal settlements, and matched packet renderings to the live archive. The web TypeScript check and all 201 review tests passed. The original freeze, validator and earlier archives were preserved.

## Remaining submission blockers

1. Report the **20%** result against the **80%** target and keep the prototype opt-in. A future revision needs a grounded abstention or evidence-inspection response for unsupported formats, plus a fallback that describes what is missing and asks a relevant question. Verify any revision offline against the original outputs and adversarial fixtures.
2. Obtain blind external assessment of the existing packet and keep reviewer judgments separate from the internal audit.
3. Reconcile the submission with the original course proposal and rubric, confirm deliverable format, and record the verified local demo.
