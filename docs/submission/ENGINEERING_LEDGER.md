# Engineering ledger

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
