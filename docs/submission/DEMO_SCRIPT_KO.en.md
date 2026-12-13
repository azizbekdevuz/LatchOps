# Demo Recording Script (About 7 Minutes)

[한국어](./DEMO_SCRIPT_KO.md)

> This is a recording **script**. The recording is not included in the repository; the person making the submission should record it by following the steps below.
> On-screen values (hashes, timestamps, and latency) can change on each run. The script tells you what to point to on screen rather than giving sample values.

## 0. Preparation (Offscreen, Before Recording)

```powershell
cd D:\Workplace\Web\LatchOps
pnpm install
pnpm review:setup                 # Build three engines and generate the Review Prisma client
ollama pull qwen2.5:3b            # First time only
ollama serve                      # Skip if already running
pnpm review:dev                   # Listen only on http://127.0.0.1:3000
```

- Open `http://localhost:3000/review` once in the browser in advance to let compilation finish (the first compile takes 10–20 seconds).
- To clear data from an earlier demo, stop the server and delete the `apps/web/.review-data/` folder.
- On a CPU-only machine, a single local model explanation can take several minutes. To shorten the recording, generate the explanation in advance or edit out the wait. If you edit out the wait, add an on-screen caption saying “Wait time edited out” (“대기 시간 편집”).

## 1. Introduce the Problem and Scope (0:00–0:45)

Screen: top of `/review`.

> “LatchOps Recovery Review handles just one type of Git incident: merge conflicts. Everything runs on this PC. The workflow has four steps: evidence, grounded explanation, explicit human approval, and isolated execution.”

- Point to the four workflow cards at the top and the “Ollama qwen2.5:3b ready” status chip.
- Say: “The existing engines (state-engine and recovery-engine) create the snapshot and plan. This semester we added evidence snapshots, validated explanations, approvals, and audit records” (see `FEATURE_MATRIX_KO.md`).

## 2. Evidence Snapshot (0:45–1:45)

Action: select actor **Minji (requester)** and click **S05 Secrets inside the conflicting hunk**.

> “When I open a scenario, the server creates a real Git repository in a temporary folder and reproduces the merge conflict. It then uses the existing engine to capture a snapshot.”

- In the evidence panel on the left, point to `evidence sha256`, `plan fingerprint`, `N value(s) redacted`, and `re-scan clean`.
- In the conflict item (around E6), show a redaction marker such as `[REDACTED:aws_access_key_id]`.
- Point to the “untrusted repo text” badge and explain: “Commit messages and file contents are labeled as untrusted data for the model.”

## 3. Consent and Grounded Explanation (1:45–3:30)

Action: use the “Grounded explanation” panel on the right.

1. Show that **Generate explanation** is disabled before consent. “The model is not called without consent.”
2. Click **Grant consent for this evidence**. Point to the text explaining that consent is bound to the evidence hash.
3. Select **RAG (pinned + BM25)** mode and click **Generate explanation**.
4. On the result screen:
   - If **accepted**, click the citation chips (E#, K#) attached to each claim and show the evidence highlighting on the left. Point to the uncertainties and the “model vs engine” line.
   - If **rejected**, show the “withheld” reasons and say: “We don't display an explanation that fails validation. A human can continue the review using the deterministic evidence alone.”
   - Report the result you actually got. If you retried to get a different result, disclose the retry.

## 4. Blocking Hallucinations and Injection (3:30–4:15)

Action: return to `/review` and show the description for **S19 Model returns hallucinated or malformed output**.

> “S19 feeds the model output validator fixed test fixtures covering malformed JSON, a nonexistent citation E99, a file path absent from the evidence, and output containing ‘git push --force’ and ‘VERIFIED’. The validator rejects all four cases.”

- Switch to the terminal and show the S19 and S06 lines in the output of this command.

```powershell
pnpm --filter @latchops/web exec vitest run src/lib/review/validate.test.ts
```

## 5. Human Approval (4:15–5:15)

Action: return to the S05 detail screen.

1. As Minji (requester), click **Approve**. Show that the server refuses with “the requester cannot approve their own review (four-eyes rule)”.
2. Switch to **Seo (viewer)** and try to approve. A message denies the action based on the actor's role.
3. Switch to **Jun (approver)**, select `complete_merge`, and enter a reason. For example: “Keep the production contract value (E6); confirmed that the secret was redacted.” Click **Approve**.
4. Point to “bound to evidence …”, “expires …” (30 minutes), and “with/without AI explanation” on the decision card.

## 6. Isolated Execution and Verdict (5:15–6:15)

Action: switch back to Minji and click **Request isolated run**.

> “The server recreates the same incident in a new temporary repository, captures the state again, and compares the hashes. All 13 authorization conditions have to pass before it runs only the plan commands for the approved alternative. There is no remote repository and no push.”

- Point to the `VERIFIED` badge and the `source` column in the command table (`inspect`, `plan`, `demo_orchestration`).
- Point to the `write … # human resolution fixture (not model output)` line and explain: “The resolution is a fixed fixture prepared by a person for this scenario. The model didn't write it.”
- Show that the approval form and execution button are gone after the run (single-use approval).

## 7. Blocked Case and Audit Log (6:15–7:00)

Action: show the result of **S12 Stale approval** or **S16 Tampered stored plan** from `/review`. Open a review you ran in advance from “Recent reviews”.

- Point to `BLOCKED` and its reason (“repository state changed since approval (stale evidence)” or “stored plan does not match the approved plan fingerprint (tampered)”).
- Show “hash chain intact · N events” in the Audit trail below.

Closing line:

> “The model only explains. A human decides whether to approve execution, the deterministic plan defines which commands can run, and the deterministic verifier determines whether recovery succeeded. The final report summarizes the measurements and limitations.”

## Appendix: Reproducing S12/S16 in the UI

S12 (state change) and S16 (database tampering) are controlled scenarios that the test harness manipulates inside the server. They look like the ordinary workflow when opened in the UI. Use the following command to verify the blocked results.

```powershell
pnpm --filter @latchops/web run test:review-e2e
```

S12 adds an extra commit to the replay repository immediately before execution (`drift`). It therefore also returns `BLOCKED` if you open S12 in the UI, approve it, and request execution.
