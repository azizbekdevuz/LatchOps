# Milestone review loop

This loop records a Git baseline, reviews the full change against it, and lets Cursor's `stop` hook request at most three corrections. It does not push, deploy, or send repository text to an external chat product.

The reviewer file requests `gpt-5.6-sol-medium`. That slug is in the model list available to this Cursor install and is a medium variant. The test runner uses `inherit`, so it is not a separate model. Record a model id only when Cursor reports one. If the reviewer falls back or no id is shown, the review is context-isolated, not model-independent. There is no signed channel from the subagent to the hook. A missing, stale, or empty test report fails the gate. The hook does not invent approval.

One activation path exists. Start a milestone with the command below. The obsolete `independent-reviewer` agent, the always-on review rule, and `.cursor/hooks/review-loop.mjs` are not part of this loop.

## Start one milestone

From the repository root, after the work you want reviewed is about to begin:

```powershell
node .cursor/review/start-milestone.mjs --id my-milestone --title "Short title" --criteria "Criterion one|Criterion two" --require "node --test .cursor/review/review-loop.test.mjs"
```

The id is a lowercase slug. The command stores the current `HEAD` and the dirty-tree status in `.cursor/milestones/active.json`. It does not reset or edit those files. If a milestone is already open, the command refuses so existing user changes are not overwritten.

The first agent stop in a conversation binds the milestone to that conversation. Other conversations are left alone.

## What happens when the agent stops

`.cursor/hooks.json` runs `node .cursor/hooks/review-stop.mjs` on the documented `stop` event. Cursor sends JSON on stdin, including `status` and `loop_count`, and accepts only `followup_message` as the continuation field. `loop_limit` is 3.

The hook writes a run under `.cursor/review-runs/<milestone-id>/<run-id>/`:

- `changes.json` lists committed, staged, unstaged, and untracked paths, plus captured untracked text and any `incompleteEvidence`
- `diff-committed.patch`, `diff-staged.patch`, `diff-unstaged.patch`, and `diff-worktree-vs-baseline.patch`
- `decision.json` records whether the hook stopped or requested a follow-up

`status` `aborted` or `error` never continues. A passing review for the current HEAD and worktree fingerprint stops with no follow-up. Otherwise the follow-up includes the gate reason and the review findings, and the correction count increases. The fourth attempt is not requested.

The parent agent is expected to delegate to the `code-reviewer` and `test-runner` subagents and then record the reviewer's JSON without editing it:

```powershell
Get-Content .\review.json -Raw | node .cursor/review/record-review.mjs --run .cursor/review-runs/<milestone-id>/<run-id>
```

`record-review.mjs` rejects a second write to the same run, a passing verdict that still has critical or high findings, and a passing verdict without a passing `test-report.json`.

## Inspect a report

Open the latest pointer:

`.cursor/review-runs/<milestone-id>/latest.json`

Then open that run's `changes.json`, patch files, `test-report.json`, `review.json`, and `decision.json`. Those directories are gitignored.

## What is automatic

- Capturing the baseline when you run the start command
- On a normal agent stop, writing the diff bundle and either stopping or submitting one follow-up message
- Refusing agent shell commands that push, hard-reset, clean, rebase, deploy, or contact Trainium, `latchops.dev`, or `api.anthropic.com`

## What Cursor still asks you to approve

- Loading project hooks in a trusted workspace. If the hook does not appear, reload the window and check the Hooks output.
- Shell, test, and browser commands the test runner needs. The guard denies the dangerous commands above; other commands still follow Cursor's normal approval rules.
- Subagent launches, if your settings require approval before a Task runs.
- Local git commits. This workflow does not create commits. Commit only when you have asked for one.

The shell guard returns `permission: deny` for invalid JSON, a missing command, and a classification error. `failClosed` is set, so a hook crash also blocks the shell command. The regex list is extra protection. Cursor's own approval prompts still apply.

A local hook-demo milestone on 2026-11-25 used this command path. The configured stop command returned a follow-up containing the adder defect, and after the fix and a fresh test report it returned `{}` with milestone status `accepted`. Cursor submits that follow-up only when an agent turn stops. This document does not claim a chat message was posted by itself.

This setup does not post into a ChatGPT conversation. No such integration is configured.
