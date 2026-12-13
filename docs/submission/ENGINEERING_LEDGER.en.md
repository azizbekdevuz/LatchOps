# Engineering ledger

[한국어](./ENGINEERING_LEDGER.md)

Branch: `fix/execution-attempt-lifecycle`. Prior reported commit `36d7362` is not HEAD. The branch tip before this lease fix was `ecd9fbc` (`fix(review): persist execution attempts before Git operations and prevent unsafe replay`). `main` is still `ba83e36`.

The six-page Korean proposal and the professor's feedback file are not in this repository. This ledger does not invent their wording.

## Decision

Execution ownership is a heartbeat, not a 15-minute timer from the start.

- The owning process writes `ownerToken` when `commandsStarted` is committed and refreshes `heartbeatAt` every 10 seconds.
- Another token cannot refresh that row.
- Reconciliation of one review looks only at that incident. A sweep without an incident id takes at most 20 oldest open attempts and does not run Git.
- A running attempt is abandoned only when its heartbeat is at least 45 seconds old, or when `commandMarkedAt` is at least 10 minutes old even if the heartbeat is fresh.
- The result row is inserted only after the attempt compare-and-set changes an open state, and only for the `ownerToken` that started the commands.
- Stale reconciliation rechecks `heartbeatAt` and the 10-minute command bound in the update itself. A heartbeat renewed after the read does not lose.
- A passed deadline aborts the in-flight Git process through the shared runner, which sends SIGTERM and then SIGKILL. Grandchildren are not assumed to die. The attempt stays `uncertain` when the side effect cannot be proven.
- This is at-most-once authorization. It is not exactly-once Git execution. A crash after the flag and before the first Git command is still `uncertain`.

## Production browser pass on 2026-11-25

`pnpm --filter @latchops/web build` exited 0. `pnpm exec next start -H 127.0.0.1 -p 3020` became ready. `/`, `/review`, and `/auth/signin` rendered. At 390px the home page did not overflow, and the mobile menu opened. Unsigned `/dashboard` and `/history` redirected to `http://localhost:3000/auth/signin`, and the browser lost the page. The server log showed no exception. Details are in `docs/qa/`. Playwright, axe, Firefox, WebKit, a signed-in session, and a browser click-through of isolated execution were not done.

## S01 explanation slice on 2026-11-25

Conflict and branch evidence are now pinned for retrieval. A version 1 fact sheet copies ours/theirs assignments from the captured hunk and marks the pre-merge base as unknown. Key facts that state an assignment need a span matching that evidence source. Instruction lines in repository text are not support for a value, and an output that opens by repeating such an instruction is rejected. Validation was not loosened.

The S01 fixture sides match the extracted hunk for `ENVIRONMENT`, `HEALTHCHECK_PATH`, `PORT`, and `REPLICAS`. A deterministic draft of that sheet was accepted with 0 unsupported key claims. It is not a model result. Ollama did not accept a connection. Groq and OpenRouter keys are unset. An Anthropic key present in `apps/web/.env` was not sent. The checked-in qwen sample from 2026-11-22 was not rewritten and was not rerun. The repository-aware model milestone is not complete.

The fact sheet in each prompt is limited to evidence that mode included. Assignment claims are checked against the cited hunk's ours and theirs values, so a reversed side, a wrong path, or a span that only contains the right tokens is rejected. Direct and RAG share one provider, temperature 0, seed 7, and a 1200-token output cap. A 24-document crowding probe keeps `PORT=7171` only when conflict hunks are pinned; BM25 alone does not retrieve it. The live call on 2026-11-25 stayed blocked: Ollama did not accept a connection, and no Groq or OpenRouter client is configured. The fixture acceptance is not an LLM score.

A Groq chat adapter now implements the existing provider interface (`https://api.groq.com/openai/v1/chat/completions`, strict JSON schema, shared temperature 0 / seed 7 / 1200 output tokens, one short 429 retry). It refuses a call with no consent flag and a prompt that still contains a secret, and it strips keys from errors. On 2026-11-25 `GROQ_API_KEY` was unset in the process and in `apps/web/.env`, so the S01 direct-versus-RAG record stayed blocked. Set that variable and rerun `scripts/review/s01-evidence.eval.ts`. Do not commit the key. Mocked HTTP tests are not a hosted score.

## Not started in this change

Groq and OpenRouter keys are not configured. Ollama was down on the last check. No new model evaluation was run. The checked-in sample remains 0 of 4 accepted explanations. Monaco, React Flow, Tree-sitter, PostgreSQL review migration, GitHub App access, GitHub Actions runners, and any VPS change are not in this commit. No macOS or Linux process was executed here.

## Checks on 2026-11-25

- `pnpm --filter @latchops/state-engine test`: 7 files, 46 passed. Includes killing a live `git hash-object --stdin` when the abort signal fires.
- `pnpm --filter @latchops/web typecheck`: exit 0.
- `npx vitest run --config vitest.review.config.ts src/lib/review/scenarios.e2e.test.ts`: 44 passed, exit 0, about 330s. Includes the stale-read heartbeat renewal, a mismatched owner token, and a deadline that cancels before Git commands.
- `next build` was not run for this commit.

## Checks on 2026-11-24

- `npx vitest run src/lib/review` in `apps/web`: 7 files, 78 passed.
- `npx vitest run --config vitest.review.config.ts src/lib/review/scenarios.e2e.test.ts`: 41 passed in 285.3s, including S01–S21. S10 took 33.2s and was not abandoned.
- `pnpm --filter @latchops/web typecheck`: exit 0.
- `next build` was not run for this commit.
- State-engine, recovery-engine, and CLI suites were not re-run.
