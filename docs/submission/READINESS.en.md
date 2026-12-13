# LatchOps readiness matrix

[한국어](./READINESS.md)

Checked on branch `fix/execution-attempt-lifecycle` from `main` `ba83e36` (that commit is two local commits after `37264c0`: wording in `http.ts`, and deletion of `DEPLOYMENT_GUIDE.md` plus `nginx.conf.example`). This file records what was inspected. It is not a claim that every row is finished.

Status words: **verified** means a command in this checkout passed; **unverified** means the code exists but this pass did not re-run it; **incomplete** means a real gap remains; **unsupported** means the product must not present it as available.

| Item | Origin | Status | Evidence |
|---|---|---|---|
| Merge-conflict capture, plan, and verdict engines | Pre-existing | unverified | Not re-run in this pass. Last recorded package runs are in `SUBMISSION_CHECKLIST_KO.md` (state-engine 45, recovery-engine 73). |
| CLI snapshot / diagnose / plan / verify | Pre-existing | unverified | CLI tests were not re-run. CLI imports stay read-only in review. |
| Recovery Review, 21 scenarios, approval, isolated Git, audit chain | University | verified | `scenarios.e2e.test.ts` 35 passed on 2026-11-24, including S01–S21. Historical deterministic file is still `results/EVAL_DETERMINISTIC.md` (2026-11-22T12:43:48Z): baseline 13/21, review 21/21. |
| Single-use approval and lost result after commands may have started | University | verified | Attempt row `commandsStarted` is committed before `executeAuthorized`. A missing result becomes `uncertain` and is not replayed. Tests cover persist failure, audit failure, kill after the flag, lease expiry, and pre-command retry. |
| Exactly-once across SQLite and Git | University | unsupported | The database commit and the Git process cannot be one transaction. The flag-before-Git gap can mark `uncertain` even if Git never started. Documented in `ARCHITECTURE.md` §2.1. |
| Direct vs RAG model quality at the proposal targets | University | incomplete | Checked-in sample is S01 and S10 only, `qwen2.5:3b`, 0/4 accepted. S10 direct is `fetch failed`. No Groq or OpenRouter key is configured, and Ollama was not accepting connections on 127.0.0.1:11434 during this pass. Targets of 80% supported explanations and ≤10% unsupported key claims are not met. |
| Demo actor tokens as production login | University | unsupported | Tokens `demo-requester-token`, `demo-approver-token`, and `demo-viewer-token` are local fixtures. Review routes still refuse non-local hosts unless `REVIEW_ALLOW_REMOTE=true`. |
| Review persistence on PostgreSQL | University | unsupported | Review data stays in SQLite (`.review-data/review.db`). The product schema in `prisma/schema.prisma` was not migrated into this workflow. |
| Windows CLI | Pre-existing | unverified | This machine is Windows, and the review end-to-end tests ran here through Git. That is not a matrix of Windows 10 and 11, nor a packaged install test. |
| macOS and Linux CLI | Pre-existing | unsupported | No runner executed those OS images in this pass. There is no GitHub Actions workflow in the repository. |
| Public deploy at latchops.dev on the existing VPS | Long-term | unsupported | No deploy, DNS, or VPS change was made. Trainium was not contacted. The earlier deployment guide and nginx example are deleted on `main` and were not restored. |
| Real participant usability study | University | unsupported | No participants were interviewed. |
| Public HTTPS auth behind a proxy | Local milestone `b858321` | incomplete | Loopback port override is tested only with `AUTH_ALLOW_DYNAMIC_LOOPBACK=true` and a loopback `AUTH_URL`. A real reverse proxy, HTTPS browser cookies, cookie chunks beyond the unit contract, and live Google/Kakao callbacks were not run. Production must leave `AUTH_ALLOW_DYNAMIC_LOOPBACK` unset. |

## Execution lifecycle that this branch does implement

`reserved` and a pre-command failure can return to the previous incident status. `running` means `commandsStarted` is already committed. The owner refreshes that row every 10 seconds. A missed heartbeat of 45 seconds, or a hard bound of 10 minutes, closes it. `succeeded` and `failed` are saved verdicts. `blocked` is a known denial before commands. `uncertain` means the result is missing after the command flag. Reconciliation does not call Git again. A new attempt needs a new incident, fresh evidence, and a new approval. Reading one review reconciles only that incident.

On 2026-11-24 the production server on `127.0.0.1:3017` showed incident `inc_c48f029608244abb` after its status was set to `uncertain`. The page showed the unknown-outcome text, hid `Request isolated run` and the approve button, and at 390px the document scroll width stayed 390. That incident was a local fixture row, not a production repository.
