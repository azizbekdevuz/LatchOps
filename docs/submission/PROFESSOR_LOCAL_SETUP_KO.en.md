# LatchOps Local Setup and Verification

[한국어](./PROFESSOR_LOCAL_SETUP_KO.md)

Extract the assignment's [source ZIP](https://github.com/azizbekdevuz/LatchOps/releases/latest/download/latchops-submission-22013143.zip) or download [GitHub main](https://github.com/azizbekdevuz/LatchOps/tree/main) with the commands below. Open PowerShell and go to the folder containing `pnpm-workspace.yaml`. You need Git, Node.js 24, pnpm 9.15.0, and an internet connection to install dependencies.

```powershell
git clone https://github.com/azizbekdevuz/LatchOps.git
cd LatchOps
```

## 1. Open the Private Recovery Review on Your PC

```powershell
git --version
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm review:setup
pnpm --filter @latchops/web db:generate
$env:AUTH_URL = 'http://127.0.0.1:3000'
$env:AUTH_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
pnpm review:dev
```

Open [127.0.0.1:3000/review](http://127.0.0.1:3000/review) in a browser. The basic exercise does not require PostgreSQL, Docker, a VPS account, or an API key. The SQLite file `apps/web/.review-data/review.db` and its tables are created automatically on first use. You do not need to copy any existing production environment files. `db:generate` generates the Prisma client used by web authentication; it does not connect to PostgreSQL.

To test the production build, stop the development server, run `pnpm build:vercel`, and then run `pnpm review:start` in the same environment. The ordinary `pnpm start` runs in public web mode, so `/review` returns 404 even locally. To change the port, set `$env:PORT = '3100'` and `$env:AUTH_URL = 'http://127.0.0.1:3100'` in the same window before starting the server, and change the port in the URL as well.

## 2. Verify with a Sample and with Your Own Repository

- **Isolated recovery exercise.** Open the built-in S03 scenario (two files: payment configuration and source code) as requester Minji. Request an isolated run without approval and confirm that it is blocked. Switch to Jun, the separate approver, enter a reason, and approve the alternative to complete the merge. Switch back to Minji and request an isolated run. Confirm that the number of conflicting files in the temporary Git repository drops from 2 to 0 and that verification completes.
- **Review a real merge conflict.** After installing the CLI from npm, open a second PowerShell window and go to a repository with an active merge conflict. Create a snapshot with the commands below. Then, as a requester or approver, go to **Import a CLI snapshot** (CLI 스냅샷 가져오기) on `/review`, click **Choose JSON file** (JSON 파일 선택), and then click **Import snapshot** (스냅샷 가져오기). Selecting a file fills the input field with JSON; you must click the import button to open the review. The original repository is read-only. The developer resolves conflicts in the real repository.

```powershell
npm install -g latchops@1.0.3
lops --version
git status --short
lops snapshot --output "$env:TEMP\latchops-snapshot.json"
```

If PowerShell blocks npm scripts, use `lops.cmd`. If you do not have a repository with a conflict, run `node demos/campus-checkout/create-payments-conflict.mjs` from the project root. This command creates the two-file conflict from the video in a temporary repository and prints its path. You can also open Review's built-in S03 scenario without any extra setup. Snapshots can contain sensitive information; do not share them publicly.

## 3. Optional Explanations

**Reproduce at no cost.** You do not need a model for the evidence and approval exercise. To verify explanation requests and validation as well, start the following local test response server in a separate window.

```powershell
$env:REVIEW_E2E_MODEL_PORT = '11435'
node apps/web/e2e/review-model.mjs
```

Apply these settings in the window where you run the Review server, then restart it. These settings apply only to the current PowerShell session.

```powershell
$env:REVIEW_MODEL_PROVIDER = 'ollama'
$env:REVIEW_OLLAMA_URL = 'http://127.0.0.1:11435'
$env:REVIEW_OLLAMA_MODEL = 'offline-review-fixture'
$env:REVIEW_ACTORS = ''
pnpm review:dev
```

In S03, consent to the use of evidence and then select **Generate explanation** (설명 생성). This mode uses predefined local test responses. To use Ollama itself, run Ollama locally and set `REVIEW_OLLAMA_MODEL` to the name of a model you have already installed.

**Live Claude explanations.** Keep your existing settings or set the following keys in `apps/web/.env.local`. Replace the placeholders in angle brackets with actual values. Use a dedicated Anthropic workspace and check the provider limit and remaining balance. Do not include this file in Git or in the submission.

```dotenv
REVIEW_MODEL_PROVIDER=anthropic
REVIEW_ANTHROPIC_API_KEY=<dedicated Anthropic API key>
REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD=<verified available amount, greater than 0 and no more than 10 USD>
REVIEW_ACTORS=[{"id":"requester","name":"Requester","role":"requester","token":"<random token 1>"},{"id":"approver","name":"Approver","role":"approver","token":"<different random token 2>"}]
```

Run `[guid]::NewGuid().ToString('N')` in PowerShell once per token to generate distinct values. `REVIEW_*` values in the parent shell take precedence over the file. Close the shell used for the free test and use a new window. Restart the server, enter the requester token in **actor token** (검토 계정 토큰), and click elsewhere to apply it. Do not enter the API key in this field. Open the review, grant consent separately, and request an explanation. Claude is not enabled if you only have the generic `ANTHROPIC_API_KEY` or use a demo account. Charges may apply, and usage verification and spending limits are enforced. If the result asks only for inspection, check the changes on both sides in the original file.

## 4. Test the Public Website's Account Flow Locally

This path is separate from the SQLite exercise above. Create an empty `latchops` database and a user in local PostgreSQL, and set the following values in `apps/web/.env.local`. If you have already created the file, add only the keys you need.

```dotenv
DATABASE_URL=postgresql://<user>:<password>@127.0.0.1:5432/latchops
AUTH_URL=http://127.0.0.1:3000
AUTH_SECRET=<long random secret>
```

```powershell
pnpm --filter @latchops/web db:generate
pnpm --filter @latchops/web run db:migrate
pnpm dev:web
```

If the Prisma CLI does not load `.env.local` automatically, set the same `$env:DATABASE_URL` in the PowerShell window where you run the migration. On the local website, sign up by email, sign in, and upload the JSON on the dashboard. Uploading a file in the browser does not require a CLI token. Google/Kakao social sign-in is optional and requires app configuration and callback registration with each provider. See `apps/web/.env.example`.
