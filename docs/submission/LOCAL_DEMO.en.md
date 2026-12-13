# Repeatable local Recovery Review demo

[한국어](./LOCAL_DEMO.md)

Use Git, Node 24 and pnpm 9.15.0. Follow the [setup commands included in the source ZIP](./PROFESSOR_LOCAL_SETUP_KO.en.md), including generating both Prisma clients and setting the local authentication origin and secret. Open `http://127.0.0.1:3000/review`. No PostgreSQL server or model is needed for local Review evidence and approval. For the production build, use `pnpm build:vercel` and `pnpm review:start` with the same local environment.

1. Select Minji and open S09. Check the conflict path, present base and ours stages, absent theirs stage and unknown blob content. Expand the plan alternatives.
2. Switch to Jun, select Complete the merge, and give an explicit reason to keep the fixture's edited route file. Switch to Minji, request the isolated run, and examine the staged path, source of commands, verification changes, and audit chain.
3. Open S07 and compare the Korean excerpts. As Jun reject the resolution with a written reason. As Minji request a run and verify the blocked outcome. S21 demonstrates a coverage stop, and S04 demonstrates a marker guard failure.
4. To inspect your own conflicted repository, build LatchOps with `pnpm build:cli`. From that repository's directory run `node <LatchOps>/apps/cli/dist/index.js snapshot --output snap.json`, import the file and compare the evidence. Keep that raw snapshot private. The import cannot execute against the original.

To demonstrate model transport without using an API or downloading weights, start the bundled **offline fixture** in its own PowerShell terminal from the LatchOps root:

```powershell
$env:REVIEW_E2E_MODEL_PORT = '11435'
node apps/web/e2e/review-model.mjs
```

Then start Review in a second terminal.

```powershell
$env:REVIEW_MODEL_PROVIDER = 'ollama'
$env:REVIEW_OLLAMA_URL = 'http://127.0.0.1:11435'
$env:REVIEW_OLLAMA_MODEL = 'offline-review-fixture'
pnpm review:dev
```

Open S05, S07, S09 or S20. Grant consent, then generate an explanation. Label the result an offline fixture response. Revoke consent to demonstrate the transport gate. Close the fixture terminal after the demo. Real local inference is optional and requires an already installed compatible Ollama model and the corresponding model ID in the environment.

The automated browser run uses a fresh SQLite database, disposable PostgreSQL, a loopback fixture model, and the production bundle. After building the web and CLI, run `$env:AUTH_E2E_CHANNEL='chrome'; pnpm --filter @latchops/web run test:auth-origin` on Windows with Chrome installed. Auth, consent, malformed responses, approvals, denial, import, and recovery are checked without paid calls.
