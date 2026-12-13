# LatchOps Anthropic usage reconciliation · 2026-12-07 KST

[한국어](./ANTHROPIC_USAGE_RECONCILIATION_2026-12-07.md)

**10 distinct Anthropic requests** recorded **85,792 input tokens** and **4,962 output tokens**, with **$0.442408 estimated usage cost**. All returned `claude-opus-5-5`. The six proposed held-out calls fit the local $2 cap check, leaving **$0.013508** after conservative reservations. Provider-side allowance remains unverified. This reconciliation made no API calls or journal writes.

## Coverage and deduplication

I searched the repository's experiment archives, benchmark results and campaign journals for direct Anthropic and routed Claude requests. The only Anthropic results with recorded request outcomes are four in the [matched premium run](./results/benchmarks/experiment-bb3fcf49-a470-4700-8802-ff6ce3576546.json) and six in the [structured follow-up](./results/benchmarks/experiment-c46a5b1f-0b2d-47ca-af70-5bdaf02c9a48.json). Six other architecture archives contain 30 planned Anthropic cases with zero dispatches. The OpenRouter architecture pilot used GPT-OSS served by Groq. It contributes zero Anthropic requests.

The stable key is provider + run UUID + case UUID. Each Anthropic case UUID joins exactly one reservation and one settlement. The full campaign join also accounts for four OpenAI results, with no unmatched reservations or settlements. Provider message IDs were not archived. Replay, review exports and summary files reuse the same outcomes. Identical Direct/RAG prompts in the follow-up have distinct case IDs, reservation timestamps and settlements, and count as separate calls. Rejected explanations still incurred usage.

## Usage and pricing

- Anthropic input counts are the adapter's archived aggregate of base input, cache creation and cache reads. Output counts are the provider-reported totals. All ten cache-creation counts are recorded as zero after adapter normalization, which also maps an absent creation field to zero. The archive lacks a separate cache-read count, an uncached-input count, and separate thinking tokens. Those values cannot be recovered from the model's output text.
- The archived requests used the standard Messages path with no prompt-cache controls, fast tier, US-only routing, or Batch API. The largest input count was 19,846. The estimate applies $4 per million input tokens and $20 per million output tokens. Published Opus 5.5 cache rates are $5 per million for 5-minute writes, $8 for 1-hour writes, and $0.20 for reads. The estimate assumes no cache activity based on the request and the available counters. Any unarchived cache reads would lower this estimate at the published standard rate. Billed thinking is already included in output usage and should not be added again. [Opus 5.5 model and prices](https://platform.claude.com/docs/en/models/opus-5-5/overview) · [Anthropic pricing and cache rates](https://platform.claude.com/docs/en/about-claude/pricing)
- Recomputed cost is `(input × 4 + output × 20) / 1,000,000` USD. It agrees exactly with all ten archived estimates and settlement amounts at the reported precision. No Anthropic call is missing a billable input or output total. All ten lack separate cache-read and thinking counts, a returned service-tier label, and invoice-level cost. The normalized zero creation counts and inferred zero reads have different evidentiary status.

## Totals by experiment, model and provider

| Scope | Requests | Input tokens | Output tokens | Estimated USD | Reserved USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Matched premium · Anthropic `claude-opus-5-5` | 4 | 32,498 | 2,672 | $0.183432 | $0.643552 |
| Structured follow-up · Anthropic `claude-opus-5-5` | 6 | 53,294 | 2,290 | $0.258976 | $1.007336 |
| **All archived Anthropic · `claude-opus-5-5`** | 10 | 85,792 | 4,962 | $0.442408 | $1.650888 |
| Matched premium · OpenAI `gpt-6.2-astra` | 4 | 20,614 | 1,766 | $0.235552 | $1.289920 |
| Matched premium · both providers | 8 | 53,112 | 4,438 | $0.418984 | $1.933472 |
| Premium campaign · both providers | 14 | 106,406 | 6,728 | $0.677960 | $2.940808 |

The OpenAI line is included for the shared campaign cross-check and uses its archived $8/$40 per-million standard rates. It contributes no Anthropic spend. The Anthropic estimate breaks down into **$0.343168 input** and **$0.099240 output**, totaling **90,754 tokens**. Across the Anthropic records, normalized cache creation sums to 0. Cache-read and thinking totals are unavailable.

## Per-request audit

Each row links the full case UUID to its settlement. The matching `<case UUID>.reserved.json` carries the full experiment ID, model, amount and timestamp. Premium and follow-up use the archives linked above. All amounts are USD. A dash denotes an unavailable separate field.

| Experiment · scenario · mode · pipeline | Case UUID | Actual model | Input | Output | Cache created | Cache read | Thinking | Verdict | Estimated USD | Reserved USD |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| Premium · S03 · direct · v3 | [`99381c9b-66ab-4f40-a94d-a13d3dc6a9ed`](./results/benchmarks/campaign-premium-final-submission/99381c9b-66ab-4f40-a94d-a13d3dc6a9ed.settled.json) | `claude-opus-5-5` | 4,345 | 928 | 0 | — | — | rejected | $0.035940 | $0.133116 |
| Premium · S03 · direct · structured | [`674584a0-ed4f-490c-8587-62c5fd61404d`](./results/benchmarks/campaign-premium-final-submission/674584a0-ed4f-490c-8587-62c5fd61404d.settled.json) | `claude-opus-5-5` | 3,593 | 423 | 0 | — | — | accepted | $0.022832 | $0.121032 |
| Premium · S10 · direct · v3 | [`05538f4d-1946-44bc-b358-e7abb781fe47`](./results/benchmarks/campaign-premium-final-submission/05538f4d-1946-44bc-b358-e7abb781fe47.settled.json) | `claude-opus-5-5` | 9,035 | 968 | 0 | — | — | rejected | $0.055500 | $0.166896 |
| Premium · S10 · direct · structured | [`46314f97-6bbe-4ab8-93cf-875c2c952f03`](./results/benchmarks/campaign-premium-final-submission/46314f97-6bbe-4ab8-93cf-875c2c952f03.settled.json) | `claude-opus-5-5` | 15,525 | 353 | 0 | — | — | accepted | $0.069160 | $0.222508 |
| Premium · S03 · direct · v3 | [`23591bee-05d8-44a4-8a6c-2ef9c87159b8`](./results/benchmarks/campaign-premium-final-submission/23591bee-05d8-44a4-8a6c-2ef9c87159b8.settled.json) | `gpt-6.2-astra` | 2,488 | 437 | 0 | — | 0 | accepted | $0.037384 | $0.266936 |
| Premium · S03 · direct · structured | [`8d135324-5790-4943-88ce-0695e8e1d87f`](./results/benchmarks/campaign-premium-final-submission/8d135324-5790-4943-88ce-0695e8e1d87f.settled.json) | `gpt-6.2-astra` | 2,033 | 423 | 0 | — | 0 | accepted | $0.033184 | $0.242768 |
| Premium · S10 · direct · v3 | [`0d53939f-fe5a-4086-81ae-76cf0c75b16c`](./results/benchmarks/campaign-premium-final-submission/0d53939f-fe5a-4086-81ae-76cf0c75b16c.settled.json) | `gpt-6.2-astra` | 5,571 | 599 | 0 | — | 0 | rejected | $0.068528 | $0.334496 |
| Premium · S10 · direct · structured | [`1e68c8d7-5c43-4cfb-90ae-d74fdfd4f179`](./results/benchmarks/campaign-premium-final-submission/1e68c8d7-5c43-4cfb-90ae-d74fdfd4f179.settled.json) | `gpt-6.2-astra` | 10,522 | 307 | 0 | — | 0 | accepted | $0.096456 | $0.445720 |
| Follow-up · S01 · direct · structured | [`ac84d6d6-6f33-415a-9c8f-d5ea41df69d1`](./results/benchmarks/campaign-premium-final-submission/ac84d6d6-6f33-415a-9c8f-d5ea41df69d1.settled.json) | `claude-opus-5-5` | 3,054 | 409 | 0 | — | — | accepted | $0.020396 | $0.115872 |
| Follow-up · S01 · rag · structured | [`61543dc0-9184-44d0-8a66-fa27bae52ef3`](./results/benchmarks/campaign-premium-final-submission/61543dc0-9184-44d0-8a66-fa27bae52ef3.settled.json) | `claude-opus-5-5` | 3,054 | 409 | 0 | — | — | accepted | $0.020396 | $0.115872 |
| Follow-up · S06 · direct · structured | [`9402322d-4ca1-46f3-a7be-2291c018e7a9`](./results/benchmarks/campaign-premium-final-submission/9402322d-4ca1-46f3-a7be-2291c018e7a9.settled.json) | `claude-opus-5-5` | 3,747 | 388 | 0 | — | — | accepted | $0.022748 | $0.122384 |
| Follow-up · S06 · rag · structured | [`3643b65d-2f0d-4fa9-83e1-a4e70d6a7c4e`](./results/benchmarks/campaign-premium-final-submission/3643b65d-2f0d-4fa9-83e1-a4e70d6a7c4e.settled.json) | `claude-opus-5-5` | 3,747 | 388 | 0 | — | — | accepted | $0.022748 | $0.122384 |
| Follow-up · S21 · direct · structured | [`3ae4a8e4-7e65-4f59-9057-bef609ce2471`](./results/benchmarks/campaign-premium-final-submission/3ae4a8e4-7e65-4f59-9057-bef609ce2471.settled.json) | `claude-opus-5-5` | 19,846 | 325 | 0 | — | — | accepted | $0.085884 | $0.265412 |
| Follow-up · S21 · rag · structured | [`e62eb8d3-cfb2-476d-88c2-715b01961c75`](./results/benchmarks/campaign-premium-final-submission/e62eb8d3-cfb2-476d-88c2-715b01961c75.settled.json) | `claude-opus-5-5` | 19,846 | 371 | 0 | — | — | accepted | $0.086804 | $0.265412 |

The journal fingerprint is `a649044e520fdb3cdbf52ffc01a4f47ec668e0afccca6714987400077a1284be` (SHA-256 of the UTF-8 JSON array of sorted `[filename, SHA-256 of file bytes]` pairs for reservation and settlement files). Matched archive SHA-256 `25d5c4538cf422a143a90c363759d2c4699101e394d77009251a05864e03aa0a`. Follow-up archive SHA-256 `de88e2f4819d7c2795f5825b7c746863e8194b7613d05cd80e4cb4bf0be5451a`.

## Reservation and $2 cap

- **Using recorded usage only**, $2.00 less $0.442408 leaves **$1.557592**. Adding the unspent proposed reservation of $0.335604 gives **$0.778012** in combined estimated historical cost and proposed exposure, leaving **$1.221988**.
- **Using the unchanged campaign guard**, $2.00 less $1.650888 in existing Anthropic reservations leaves **$0.349112**. Adding $0.335604 would bring reserved exposure to **$1.986492**, leaving **$0.013508**. Campaign-wide reservations would reach **$3.276412**, leaving **$0.723588** under the $4 reserve ceiling in the $5 authorization.
- The $1.208480 difference between Anthropic reservations and estimated usage comes from reserving a conservative prompt byte-based token ceiling plus a margin and the full configured output budget for each call. The historical calls used fewer tokens. The append-only campaign guard retains the original reservations after settlement.
- **Before safe execution**, confirm that the credential's dedicated workspace has an enforced $2 hard cap and at least **$0.335604** of usable allowance, including organization-level constraints. Under a $2 cap, current billed and pending usage must be **$1.664396 or less**. The local records cover archived LatchOps calls. They cannot establish account-wide Anthropic billing, other workloads, pending charges or billing adjustments. A current read-only Console check or export can supply that evidence without an Admin API key. [Anthropic Console cost reporting](https://support.claude.com/en/articles/9534590-cost-and-usage-reporting-in-the-claude-console) · [Frozen held-out protocol](./HELD_OUT_PROTOCOL_2026-12-07.en.md)
