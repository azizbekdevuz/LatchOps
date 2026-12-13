# LatchOps CLI

[한국어](./README.md)

CLI for read-only Git diagnostics and deterministic recovery planning and verification. These commands run locally without an LLM or network access.

## Installation

Use Node.js 20.9 or later and Git. Install or run the standalone package with:

```sh
npm install -g latchops
lops --help
npx --package=latchops lops --help
```

Both `latchops` and `lops` are available after global installation.

## Run from the source checkout

```bash
# From repository root
pnpm install
pnpm build:cli

# Read-only SnapshotV1 JSON
pnpm cli snapshot --pretty
pnpm cli snapshot -o diagnostics.json

# Deterministic diagnosis / plan / verify, all local
pnpm cli diagnose --json
pnpm cli plan --output plan.json
pnpm cli verify --plan plan.json
pnpm cli doctor

```

## Public incident room and private Review

From a repository you want to inspect, run `lops snapshot --output snapshot.json`. Sign in to the hosted dashboard and upload the JSON file. The incident room displays the diagnosis, recovery plan, and verification from a follow-up snapshot. [Open the dashboard](https://latchops.dev/dashboard)

For evidence-grounded AI explanations, approval, and isolated recovery on supported fixtures, use private Recovery Review. Imported repositories remain read-only. [Download the source ZIP and local setup guide](https://github.com/azizbekdevuz/LatchOps/releases/latest/download/latchops-submission-22013143.zip)

### Token-authenticated CLI upload

Once you have a CLI token, set `LATCHOPS_API_TOKEN` in your shell and run:

```sh
lops send --api-url https://latchops.dev --open
```

`lops send` posts to `POST /api/v1/cli/incidents/ingest`. Organization owners and admins manage tokens through the authenticated `/api/v1/organizations/{orgId}/cli-credentials` API. The API returns the secret once at creation. The dashboard currently supports signed-in JSON upload, which uses your web session and requires no CLI token.

| Variable | Purpose |
|---|---|
| `LATCHOPS_API_TOKEN` | Bearer token (`lops_live_<16-char-id>.<43-char-secret>`) |
| `LATCHOPS_API_URL` | API base URL (default `http://localhost:3000`) |

`lops doctor` checks token presence and format. Missing/invalid token exits with code **2** on `send`.

### Retry-safe idempotency (client state)

`lops send` persists a **pending-send record** before upload so retries after network failures reuse the same `Idempotency-Key`:

| Platform | State directory |
|---|---|
| Linux / macOS | `~/.latchops/pending-sends.json` |
| Windows | `%LOCALAPPDATA%\LatchOps\pending-sends.json` |

- Keys are reused when the **request body hash** and **API origin** match a pending entry.
- Pending records are cleared on definite success (2xx) or non-retryable errors (400/401/403/413/409).
- Uncertain failures (timeouts, 5xx) retain the key for safe retry.
- Entries older than **7 days** are pruned on read.
- Files are written with mode `0600`; directories `0700` where supported.
- Bearer tokens are **never** stored in the state file.
- Override for CI: `lops send --idempotency-key <key>`

The root `package.json` script `"cli": "pnpm --filter latchops start"` forwards arguments to the built CLI (`latchops` binary inside the package).

## Commands

| Command | Description |
|---------|-------------|
| `snapshot` | Capture repository state as `SnapshotV1` JSON |
| `diagnose` | Capture state and print the deterministic classification (`RepoSignalsV1`) |
| `plan` | Generate a deterministic, advisory `RecoveryPlanV1` (never executes commands) |
| `verify` | Verify recovery progress against a previously saved plan artifact |
| `doctor` | Check the local environment (git, repository, read-only commands, runtime) |
| `send` | Capture + POST to `/api/v1/cli/incidents/ingest` (requires `LATCHOPS_API_TOKEN`) |

### Options

**snapshot**

- `-o, --output <file>` — write JSON to file instead of stdout
- `--pretty` — formatted JSON

**diagnose**

- `--json` — output signals as JSON

**plan**

- `--json` — output the plan artifact as JSON
- `-o, --output <file>` — write the plan artifact to a file for later verification
- `-a, --alternative <id>` — select a specific alternative path where applicable

**verify**

- `-p, --plan <file>` — path to a plan artifact produced by `lops plan --output`
- `--json` — output the verification result as JSON

**doctor**

- `--json` — output the checks as JSON
- `-u, --api-url <url>` — validate an API URL format (optional)
- `--check-api` — also check API reachability (requires `--api-url`)

**send**

- `-u, --api-url <url>` — API base (default `http://localhost:3000`)
- `-o, --open` — open incident URL in browser

**Environment:** `LATCHOPS_API_URL` overrides the default API URL.

Exit codes are stable and documented in `apps/cli/src/exit-codes.ts` (`0` success/clean, `1` runtime error, `2` usage error, `3` not a repo / git missing, `4` issues found, `5` verification incomplete).

## Install from a local tarball

From the workspace root, build and pack the standalone CLI. The internal packages are bundled.

```powershell
pnpm build:cli
pnpm --dir apps/cli pack
npm install -g ./apps/cli/latchops-1.0.3.tgz
lops --version
```
