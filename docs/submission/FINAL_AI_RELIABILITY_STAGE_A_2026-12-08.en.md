# Stage A live AI reliability results · December 8, 2026 KST

[한국어](./FINAL_AI_RELIABILITY_STAGE_A_2026-12-08.md)

Two frozen `claude-opus-5-5` requests used the production-equivalent `structured-facts-v1-evidence-v2` contract. Both returned valid JSON and passed schema and grounding validation. The independent internal source audit accepted one of two explanations for practical usefulness. This smoke test reused earlier scenarios. The independent ≥80% target remains unverified.

| Scenario | Original held-out verdict | Stage A validator | Stage A source and usefulness audit | Input / output | Latency | Estimated USD |
| --- | --- | --- | --- | ---: | ---: | ---: |
| S05 | Rejected | Accepted | Rejected. E6 supports both shown host and pool-size differences, with secrets masked. The live decision identified the file and hunk but gave no concrete inspection action. | 3,830 / 249 | 4,253 ms | 0.020300 |
| S07 | Rejected | Accepted | Accepted grounded AI explanation. E6 supports both correctly attributed Korean excerpts. The decision to keep or combine the shown text was actionable. | 2,591 / 186 | 2,692 ms | 0.014084 |

Anthropic reported zero cache writes, cache reads, and thinking tokens for both calls. The reported usage and published standard pricing give an estimated **$0.034384**. Stage A reserved **$0.124640** and used no retries. The $5 instruction changed the local authorization; the existing Anthropic hard cap stayed in force. The stage used preserved historical settlements for local reconciliation after the account owner waived a fresh Console check. Account-wide provider charges remain unavailable. [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)

The live archive preserves the exact generated text, usage, provider request IDs, frozen model configuration, prompts, and evidence. The adapter does not archive the complete HTTP response envelope.

The source audit separates correct facts, supported references, and coverage from decision usefulness. S05 exposed a rendering defect: `inspect-evidence` for a redacted configuration hunk used a generic question despite showing both public settings and the masked entries. The renderer now gives a concrete local check for a cited hunk with observed masked settings and keeps the credentials private. Eligibility, authorization, attribution, and the model contract remain strict. Offline replay retained both automated verdicts and improved S05's rendered action. The independent live verdict remains recorded as rejected.

Stages B and C stayed gated. The frozen smoke test included a material usefulness failure, and there is no fresh inference result for the renderer correction. The historical matched comparison remains 5/8, the selected follow-up remains 6/6, and the independent held-out primary remains 1/5 (20%), with the S11-derived challenge recorded separately as accepted.

After the fix, 310 web unit tests, five targeted backend E2E checks, the two-response archive replay, all 13 production Chrome tests, TypeScript, and the full production build passed. The browser regression exercises the specific S05 inspection rendering and checks that credentials stay out of the explanation. The submitted application still uses its local Ollama endpoint. The Claude experiment measured the shared contract through the direct API adapter.

[Exact live archive](./results/benchmarks/experiment-1ef273d5-e582-4c0b-a8dc-d87ffd087a28.json) · [Blinded review packet](./results/benchmarks/experiment-review-1ef273d5-e582-4c0b-a8dc-d87ffd087a28.json) · [Internal source audit](./results/benchmarks/campaign-final-ai-reliability/stage-a-audit.json) · [Frozen pre-dispatch record](./FINAL_AI_RELIABILITY_2026-12-08.en.md)
