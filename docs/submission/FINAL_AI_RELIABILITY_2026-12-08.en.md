# Final AI reliability verification · December 8, 2026 KST

[한국어](./FINAL_AI_RELIABILITY_2026-12-08.md)

## Result

The final campaign made zero model-generation requests and spent $0.00. Stage A was blocked before dispatch by the provider spending gate. The five-case source audit passed with deterministic responses. Stages B and C remain unevaluated, and there is no revised live acceptance rate.

The frozen historical results remain 5/8 premium matched, 6/6 selected follow-up, 1/5 (20%) independent primary, and a separate accepted S11 challenge. Offline replay retained all six held-out verdicts. The original held-out archive SHA-256 is `32ce2bede7dc0efc0feebf25efbcb57a9bc016b3dc836e640ef2367e5f87705c`. [Historical evaluation](./HELD_OUT_EVALUATION_2026-12-07.en.md)

## Runtime fixes

- The hosted evaluator had a parallel prompt assembly path and could spend on cases the local service would send directly to deterministic inspection. Evidence-v2 now shares preparation, schema, response checks and rendering with Review. The evaluator records unsupported cases as deterministic fallback and keeps them in the planned denominator with no request or reservation.
- Incomplete-incident rendering could replace the model's choice with an inspection question after validation. The eligibility list and validator now require the decision to cite a capture gap or truncated hunk before choosing a resolution. Rendering still lists the entire known coverage gap without assuming what was omitted.
- The direct Claude adapter now records reported uncached input, cache read/write tokens, thinking tokens, request ID, and billing mode when supplied. The frozen run explicitly uses the standard tier, standard speed, and global inference. An unexpected billed cache write or billing mode stops the runner. Cache-read credits affect the cost estimate only. The reservation covers all input at full price and all output tokens, including thinking.
- The production HTTP route remains loopback Ollama only. The consent-gated service can be exercised with a mock Claude adapter in a disposable repository. The benchmark archive records the exact rendered prompt, source evidence, provider and local schemas, and source fingerprints. It archives returned model text and normalized usage on live attempts. This dry archive has no provider response.

## Stage A and B frozen cases

The freeze is `structured-facts-v1-evidence-v2`, `claude-opus-5-5`, direct mode, low effort, adaptive thinking, and a maximum of 1,280 output tokens. The source-based preflight checked both Git sides and the resulting developer action. These five cases are regression cases from the original held-out run. [Freeze](./results/benchmarks/experiment-15a12911-b9ae-427c-9414-d9612ed20525.json) · [Independent offline fixture assertions](../../apps/web/scripts/review/final-reliability.eval.ts)

Freeze SHA-256 `da0183d08a8a645b81526683498c75fae6268bc37f37072b550f63192b38eec8`.

| Stage | Case | Original verdict | Source-based offline preflight | New live verdict | Worst-case USD |
| --- | --- | --- | --- | --- | ---: |
| A | S05 | Rejected | Both DB host and pool changes attributed correctly. Credentials stay masked. The developer chooses the intended values. | No request | 0.067940 |
| A | S07 | Rejected | Both Korean excerpts retain their side and wording. The developer can choose or combine the prose. | No request | 0.056700 |
| B | S08 | Accepted | Port and worker settings verified on both sides. The decision names both settings. | No request | 0.059880 |
| B | S09 | Rejected | Fresh capture shows base and ours observed, theirs absent, and blob content unknown. It asks for local index inspection. The historic capture lacks those stage details. | No request | 0.054744 |
| B | S20 | Rejected | Hotfix on ours and beta on theirs, in the original order. The developer can choose or combine the notes. | No request | 0.056676 |

## Scoring before inference

Every planned case stays in the denominator, including unsupported captures. Accept a substantive AI explanation only if it parses, meets the contract, uses authorized source-backed references, states values and sides correctly, covers all material visible differences, preserves redactions and unknowns, and ends with a useful action. Risks are optional and must be supported and marked as possible. Accept grounded AI inspection separately only if the model identifies the relevant missing evidence and directs a concrete check. A deterministic fallback supplies zero AI acceptances. Record rejected output, fallback-only, and provider failure separately. A combined rate includes substantive and justified model inspection. Only a new unseen 20-case set can establish the planned 16/20 target. Gate that set on regression readiness. Independent review compares raw selections and the rendered explanation with the source, before checking the validator verdict. The available review is internal.

## Spending gate

The read-only model metadata call authenticated the repository-root key and returned the requested model with a 1M-token input limit and a 128,000-token output limit. That endpoint does not establish workspace identity, provider spend cap, account-wide charges, or pending usage. The billing Console required sign-in and no scoped Admin credential was available. Published pricing is $4 per million standard input tokens, $20 per million output tokens and $0.20 per million cache reads. No cache writes were requested. [Model metadata](https://platform.claude.com/docs/en/api/http/models/retrieve) · [Pricing](https://platform.claude.com/docs/en/about-claude/pricing) · [Provider caps](https://platform.claude.com/docs/en/manage-claude/workspaces)

The historical journal reconciles 16 Anthropic requests, $0.547320 estimated charges and $1.986492 conservative reservations, with zero outstanding or unpriced requests. Under its unchanged $2 ceiling, only $0.013508 in reserved headroom remains. Stage A alone requires $0.124640, exceeding that headroom by $0.111132. All five require $0.295940. The hypothetical sum of Stage A reservations and historical reservations is $2.111132. Historical recorded estimated charges are a separate figure and cannot authorize additional workspace spending.

The separate final evaluation ledger has a $2.00 authorization and $1.60 conservative local planning ceiling. The freeze records zero reservations and zero dispatches. The full additional $2.00 remains unused. The required provider-side allowance is unverified. No historical ledger or cap was altered.

## Application verification

- 309 web unit tests, 47 Review backend E2E cases, and the web TypeScript check passed. The backend suite includes the Git no-op and merge-tree oracle, missing consent, prompt injection, incomplete capture, stale approval, and interrupted execution. The independent five-case dry audit and all three historical replay suites passed. All 72 historical benchmark and journal files match the previous submission ZIP byte for byte.
- All 13 Chrome tests passed against the production bundle, covering disposable PostgreSQL migrations and shutdown, model consent, evidence and fallback rendering, human decisions, isolated recovery and read-only CLI import. The separate Claude adapter test passed through the consent-gated service and rejected a reply with a provider truncation status.
- The full `pnpm build:vercel` build passed after the Review tests released the Windows Prisma client. The initial concurrent build hit a DLL lock. Repository lint and `git diff --check` passed. The production trace manifests excluded the checked private environment and test PostgreSQL configuration paths. Existing Next.js middleware, Browserslist, and Turbopack tracing warnings remain.
