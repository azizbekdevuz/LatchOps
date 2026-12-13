# LatchOps

<p align="center">
  <img src="./docs/brand/latchops-lockup-on-dark.png" alt="LatchOps. Evidence-backed Git recovery." width="640" />
</p>

**Classify a dangerous Git state, explain it from evidence, and recover only after a person approves.**

LatchOps is a local safety layer for repository recovery. Deterministic engines classify the snapshot and write the plan. With consent, a model can explain the evidence. Review shows validated explanations with authorized references. A second person approves one plan alternative. Execution happens in a throwaway repository, never in yours, and never pushes.

The current incident type is `merge_conflict`.

---

## Recovery Review

For the course evaluation, follow the [Korean clean-install guide](./docs/submission/PROFESSOR_LOCAL_SETUP_KO.md) included in the source ZIP. The [public incident room](https://latchops.dev/dashboard) supports sign-in, JSON snapshot upload, advisory recovery plans, incident history, and verification against a later snapshot. Public CLI uploads use an API-issued token. You can also upload JSON using your signed-in browser session. Private Recovery Review handles optional evidence-grounded AI explanations, explicit approval, and isolated runs on supported fixtures. For local testing, open **http://127.0.0.1:3000/review**.

```bash
pnpm install --frozen-lockfile
pnpm review:setup          # build the engines and generate the review Prisma client
pnpm --filter @latchops/web db:generate
AUTH_URL=http://127.0.0.1:3000 AUTH_SECRET=latchops-local-demo-only-do-not-use-in-production pnpm review:dev
```

Flow: **evidence → grounded explanation → explicit approval → isolated run**.

1. **Evidence.** `@latchops/state-engine` and `@latchops/recovery-engine` capture the snapshot and plan. Recovery Review numbers the facts (`E1`…), redacts secrets, re-scans the result, and hashes it.
2. **Explanation.** Review selects Claude by default. Hosted inference requires private actors, a server-side key, a verified spending allowance, and consent. Set `REVIEW_MODEL_PROVIDER=ollama` to use a local model. The app validates references and renders facts from source evidence. Evidence and inspection remain available without model access.
3. **Approval.** An approver who is not the requester picks one engine alternative and writes a reason. The approval expires in 30 minutes and can be used once.
4. **Isolated run.** The server rebuilds the incident in a temporary repository, re-hashes it, and runs `authorizeExecution`. Only commands from the approved plan alternative can run. `verifyRecovery` decides `VERIFIED` or `FAILED`. A denied run is `BLOCKED`.

```bash
pnpm review:test           # unit tests and 21 scenario end-to-end tests; no model
pnpm review:eval           # baseline vs Recovery Review -> docs/submission/results/
```

`REVIEW_EVAL_LLM=1 pnpm review:eval` also calls the local model (direct context vs retrieval). On CPU that takes a long time.

To review your own repository, run `pnpm build:cli` from this checkout. From the repository under review, run `node <LatchOps>/apps/cli/dist/index.js snapshot --output snap.json`. Import the file at `/review`. CLI imports are read-only. Keep raw snapshot files private because redaction occurs during import.

For production-mode local Review, run `pnpm build:vercel` then `pnpm review:start`. Use Git, Node 24 and the pnpm version pinned in this repository. Review uses local SQLite; the account and organization pages require PostgreSQL and the configuration in [the environment example](./apps/web/.env.example). Review is disabled on Vercel. The [repeatable local demo](./docs/submission/LOCAL_DEMO.md) includes an offline browser fixture and a walkthrough of approval, denial, and recovery.

### Optional hosted Claude for local Review

1. Set up a dedicated Anthropic workspace with an enforced cap of at most **$10** and a dedicated key. Verify available allowance in the Console. Use custom `REVIEW_ACTORS` with private tokens.
2. Set `REVIEW_MODEL_PROVIDER=anthropic`, `REVIEW_ANTHROPIC_API_KEY`, and `REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD` in the server's private environment. Enter up to $10 of verified allowance for the lifetime of this ledger. Use one persistent Review SQLite database per workspace and keep it backed up. Use the same ledger on restarts. [Anthropic workspace limits](https://support.claude.com/en/articles/9796807-create-and-manage-workspaces-in-the-claude-console)
3. In Review, check the model and evidence fingerprint. Grant consent, then select **Generate explanation**. That action sends authorized, redacted facts to Claude Opus 5.5. Consent belongs to the signing actor and this model and snapshot. Revocation blocks subsequent reservations. It cannot retract a request already reserved for dispatch or data already sent.

The application reserves each request at standard global prices, including the full 1,280-token output allowance. It uses at most 80% of the configured allowance, so a $10 configuration admits at most $8 in settled charges plus outstanding reservations. The local balance uses recorded usage and pricing estimates. It cannot query account-wide spend or enforce Anthropic billing. Use the workspace cap as a separate enforcement layer and account for provider reporting delays. Provider failures or ambiguous usage keep their reservation and stop further Claude requests on that ledger. Review continues to show local evidence and inspection steps. The service sends no automatic retries or fallback model calls. [Opus 5.5 pricing](https://platform.claude.com/docs/en/models/opus-5-5/whats-new-opus-5-5)

Korean submission notes: [`docs/submission/`](./docs/submission/README.md).

---

## Layout

| Piece | Role |
|---|---|
| `packages/schema` | Zod contracts: `SnapshotV1`, `RepoSignalsV1`, `RecoveryPlanV1` |
| `packages/state-engine` | `captureSnapshot`, `computeRepoSignals` |
| `packages/recovery-engine` | `generateRecoveryPlan`, `verifyRecovery` |
| `apps/cli` | Read-only `snapshot`, `diagnose`, `plan`, `verify`, `send` |
| `apps/web/src/lib/isolation` | Local Git workspace, plan-command allowlist, verdict |
| `apps/web/src/lib/review` | Evidence, consent, retrieval, validation, approval and audit. `service.ts` handles changes and `review-queries.ts` assembles the read model. |
| `apps/web` | Incident room and `/review` |

```text
SnapshotV1 → RepoSignalsV1 → RecoveryPlanV1
        → numbered evidence → optional cited explanation
        → human approval → isolated allowlisted exec → verifyRecovery
        → VERIFIED | FAILED | BLOCKED
```

---

## CLI

```bash
pnpm build:cli
pnpm cli diagnose
pnpm cli plan
pnpm cli snapshot --output snap.json
```

`snapshot`, `diagnose`, `plan`, and `verify` do not modify the repository they inspect.

Install the standalone npm package with `npm install -g latchops` and run `lops --help`. The `latchops` executable remains available as an alias. See the [CLI installation instructions](./apps/cli/README.md#installation).

---

## Hackathon archive

The Daytona / Nosana HackSprint proof (`/hacksprint`, `/proof`, sponsor keys) is not on this branch. The exact main tip from that demo is `archive/daytona-hacksprint` (`8c1d850`). The reusable Git pieces from that demo now live under `apps/web/src/lib/isolation`. The pre-review explanation evidence builder is `apps/web/src/lib/review/legacy-evidence.ts`, and it is used only to measure the baseline.

---

## Honesty

- Plans and verdicts come from the engines. The model does not write commands and does not decide `VERIFIED` or `FAILED`.
- Review scenarios rebuild a fictional checkout-service conflict. They are not a customer repository.
- The [archived deterministic evaluation](./docs/submission/results/EVAL_DETERMINISTIC.md) recorded 13/21 for the legacy baseline and 21/21 for Recovery Review. The separate [original model held-out evaluation](./docs/submission/HELD_OUT_EVALUATION_2026-12-07.md) recorded 1/5 (20%) on the primary cases, with the S11-derived challenge passing separately. A later [frozen 20-case unseen evaluation](./docs/submission/FINAL_RELIABILITY_LIVE_2026-12-10.md) with Claude Opus 5.5 recorded 17/20 (85%) after internal source review. Ten results were substantive grounded explanations and seven were grounded inspection requests.
- Demo actor tokens on `/review` are local identities, not accounts.

## Brand assets

Raster crops of the supplied masters. These are not SVG files, and the glossy edges are the source artwork.

| Use | File |
|---|---|
| README and dark slides | `docs/brand/latchops-lockup-on-dark.png` (full mark and tagline on a dark plate, so the white wordmark stays visible) |
| Transparent lockup | `apps/web/public/brand/latchops-lockup.png` |
| Navigation, footer, sign-in | `apps/web/public/brand/latchops-wordmark.png` |
| Light surfaces | `apps/web/public/brand/latchops-wordmark-light.png` |
| App icon, favicon, Apple touch icon | `apps/web/src/app/icon.png`, `apps/web/src/app/apple-icon.png` |
| Monochrome symbol | `apps/web/public/brand/latchops-mono.png` (small disconnected specks removed; not used in the site chrome) |

Original files are in `branding/source/`. Do not upscale these rasters.

MIT
