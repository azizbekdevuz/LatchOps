# LatchOps held-out execution preflight · 2026-12-07 KST

[한국어](./HELD_OUT_EXECUTION_PREFLIGHT_2026-12-07.md)

**Blocked at provider reconciliation.** Zero model requests, zero new reservations and $0.00 new model cost. The following checks used the frozen archive and the existing campaign journal. [Protocol and scoring criteria](./HELD_OUT_PROTOCOL_2026-12-07.en.md)

## Verified locally

- The frozen archive SHA-256 is `22c0b0011926ba6d5fdabb8835892595a780424d16cb5b86fcdeadfd25b43b70`. All 24 recorded source and tooling fingerprints, six prompt/schema/evidence hashes, and all six reservations matched. The matrix is Direct on `claude-opus-5-5`, structured-facts, low adaptive thinking, and 1,280 maximum output tokens. [Frozen archive](./results/benchmarks/experiment-f9a5702d-3462-42dc-a28b-874fef841fb8.json)
- The journal fingerprint is unchanged at `a649044e520fdb3cdbf52ffc01a4f47ec668e0afccca6714987400077a1284be`. Each of 14 reservations and settlements matched its archived model response and token-based charge calculation. No unsettled or unverifiable local entry, reservation lock, or held-out dispatch marker was present.
- Anthropic's published $4 per million input tokens and $20 per million output tokens match the frozen prices. The adapter requests standard inference without cache writes, fallback or fast mode. [Claude Opus 5.5 pricing](https://platform.claude.com/docs/en/models/opus-5-5/overview)
- The Anthropic entries record **$0.442408** in usage-based estimates and **$1.650888** in reservations. OpenAI entries record **$0.235552** in estimates and **$1.289920** in reservations. The cumulative figures are **$0.677960** estimated usage and **$2.940808** reserved. The amounts were reconciled against response usage, and provider billing is still unverified.

## Reservation and dispatch decision

- S05 **$0.051732**, S07 **$0.051792**, S08 **$0.057464**, S09 **$0.049336**, and S20 **$0.051768**. Primary subtotal **$0.262092**.
- S11-derived challenge **$0.073512**. Combined new reservation **$0.335604**.
- The resulting journal reservation would be **$1.986492** Anthropic and **$3.276412** campaign-wide. That leaves **$0.013508** under the $2 Anthropic hard cap and **$0.723588** under the existing $4 reservation ceiling in the $5 campaign.
- For the provider gate, the workspace that owns the inference credential must have at least **$0.335604** of confirmed usable allowance. Under a $2 enforced cap, that requires verified month-to-date billed usage plus any pending or unaccounted charges of at most **$1.664396**, as well as adequate organization-level allowance. The local journal cannot account for other credentials, workloads, or billing adjustments.
- The account owner authorized dispatch subject to the cap and offered verbal confirmation. The current billed amount or remaining allowance was unavailable. The Claude Console requested sign-in, and the available inference credential cannot access account billing. A signed-in Console view or a read-only export scoped to the same workspace can supply the missing figure without exposing credentials. [Claude Console cost and usage](https://support.claude.com/en/articles/9534590-cost-and-usage-reporting-in-the-claude-console) · [Credential requirements for billing reports](https://platform.claude.com/docs/en/manage-claude/usage-cost-api)

## Evaluation and submission implications

All five primary cases and the S11-derived challenge are **unattempted**. Held-out acceptance, grounding, omissions, usefulness, latency and cost per explanation are unmeasured. Four primary cases would need to pass to meet the registered 80% threshold. The earlier matched result remains 5/8 (62.5%). The earlier structured 4/4 and selected follow-up 6/6 are separate evaluations.

1. Verify the provider allowance and use the frozen inputs for any eligible one-shot run. Keep the five primary cases and S11 separate, and retain unsupported formats in the primary denominator.
2. Obtain blind external developer review of the complete renderings after generation. Score factual grounding, unknowns, completeness and decision usefulness independently of validator acceptance.
3. Obtain the original proposal and rubric, verify the submission format, and record the already verified local demo. [Requirements and release evidence](./FINAL_EVIDENCE_2026-12-07.en.md)
