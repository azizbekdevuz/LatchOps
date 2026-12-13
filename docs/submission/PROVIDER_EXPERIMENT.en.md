# LatchOps provider experiment

[한국어](./PROVIDER_EXPERIMENT.md)

The runner captures each Git fixture once and holds the redacted evidence constant across v3 and structured-facts-v1. The prompts and schemas differ. RAG uses the existing BM25 evidence selection. v3 also receives its selected runbook text, while the structured contract cites only incident facts.

## First matrix

The example plans four requests per provider: S03 and S10 in direct mode, with both pipelines. Requests are ordered by provider and paired by scenario. Start with a same-model pair. Cross-provider comparisons measure model plus provider behavior unless a separate matched-model comparison isolates routing.

- OpenRouter GPT-OSS 120B on Groq: about **$0.0357** reserved. The endpoint catalog lists structured output and the quoted pricing. Recheck before running. The runner restricts routing to that upstream and disables fallbacks. [Endpoint catalog](https://openrouter.ai/api/v1/models/openai/gpt-oss-120b/endpoints) · [Routing and price limits](https://openrouter.ai/docs/guides/routing/provider-selection)
- Claude Haiku 5.5: about **$0.0768** reserved using the higher published input and output tier. The plan uses low-effort adaptive thinking. [Model and pricing](https://platform.claude.com/docs/en/models/haiku-5-5/overview) · [Messages structured output](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
- OpenAI GPT-6 Luna: about **$0.0267** reserved using the published higher long-context rate. The example uses standard service, low reasoning effort, and disables implicit prompt caching. The catalog currently lists only the alias as a snapshot. The runner stops if the API reports a different identity. [Model and pricing](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)

The dry-run projected **$0.1393 for 12 requests**, rounded up to four decimal places. This is a reservation estimate for the checked-in plan. Re-run the dry plan after changing prices, prompts, limits, modes, or models.

## Configure and dry-run

From the repository root in PowerShell:

~~~powershell
Set-Location apps/web
$env:REVIEW_EXPERIMENT_CONFIG = 'scripts/review/experiment.example.json'
Remove-Item Env:REVIEW_EXPERIMENT_LIVE, Env:REVIEW_EXPERIMENT_CAPS_CONFIRMED -ErrorAction SilentlyContinue
node node_modules/vitest/vitest.mjs run --config vitest.review.config.ts scripts/review/benchmark-providers.eval.ts
~~~

For an OpenRouter-only first round with a lower total budget:

~~~powershell
$cfg = Get-Content scripts/review/experiment.example.json -Raw | ConvertFrom-Json
$cfg.providers = @($cfg.providers | Where-Object provider -eq 'openrouter')
$cfg.pipelines = @('v3', 'structured-facts-v1')
$cfg.modes = @('direct')
$cfg.budgetUsd = 0.25
$cfg.maxRequests = 4
$cfg.externalCapsUsd = [pscustomobject]@{ openrouter = 0.10 }
$trial = Join-Path $env:TEMP ('latchops-experiment-' + [guid]::NewGuid() + '.json')
$cfg | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $trial -Encoding utf8
$env:REVIEW_EXPERIMENT_CONFIG = $trial
node node_modules/vitest/vitest.mjs run --config vitest.review.config.ts scripts/review/benchmark-providers.eval.ts
~~~

Set the model ID and reviewed pricing together when changing a model. Set actualModel if the API returns a different canonical ID. OpenRouter additionally requires pin and servedBy. Set promptVariant to few-shot for the v3 prompt comparison. It has no effect on the structured pipeline. Add rag to modes only after checking the resulting projection and request count.

For the structured pipeline, `structuredPromptRevision` defaults to `structured-facts-v1-eligible-refs`. Set it to `structured-facts-v1-original` to reproduce the pilot prompt, or explicitly select `structured-facts-v1-evidence-v2` for the revised extraction, response contract and rendering. Keep revisions separate when comparing models. The archived runs remain the source for exact inputs and historical verdicts.

## Later live run, after authorization

Use dedicated credentials. Verify hard caps on the provider side. Their remaining limits must sum to no more than the experiment budget. The example allocates $0.10 OpenRouter, $0.20 Anthropic, and $0.20 OpenAI. If an account cannot set a sufficiently small enforced cap, exclude that provider from live use. Inference keys cannot verify the dashboard settings. [Anthropic workspace caps](https://support.claude.com/en/articles/9796807-create-and-manage-workspaces-in-the-claude-console) · [OpenAI hard spend limits](https://developers.openai.com/api/docs/guides/spend-limits) · [OpenRouter key credit limits](https://learn.openrouter.ai/courses/first-request/create-an-api-key)

Prompt for only the keys needed by the selected plan. These values stay in the PowerShell process and its children.

~~~powershell
$env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Anthropic API key' -AsSecureString)).Password
$env:OPENAI_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'OpenAI API key' -AsSecureString)).Password
$env:OPENROUTER_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'OpenRouter API key' -AsSecureString)).Password
~~~

Only after checking the dry report, availability, current prices, and dedicated hard caps:

~~~powershell
$env:REVIEW_EXPERIMENT_CAPS_CONFIRMED = '1'
$env:REVIEW_EXPERIMENT_LIVE = '1'
try {
  node node_modules/vitest/vitest.mjs run --config vitest.review.config.ts scripts/review/benchmark-providers.eval.ts
  if ($LASTEXITCODE -ne 0) { throw 'Benchmark halted. Inspect its checkpoint before considering another run.' }
} finally {
  Remove-Item Env:REVIEW_EXPERIMENT_LIVE, Env:REVIEW_EXPERIMENT_CAPS_CONFIRMED, Env:ANTHROPIC_API_KEY, Env:OPENAI_API_KEY, Env:OPENROUTER_API_KEY -ErrorAction SilentlyContinue
}
~~~

Inspect the run and locate the separate review packet:

~~~powershell
$dir = '../../docs/submission/results/benchmarks'
$file = Get-ChildItem $dir -Filter 'experiment-*.json' |
  Where-Object Name -NotLike 'experiment-review-*' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
$report = Get-Content $file.FullName -Raw | ConvertFrom-Json
$report.projection
$report.groups | Format-List
Get-Item (Join-Path $dir ("experiment-review-" + $report.runId + ".json")) -ErrorAction SilentlyContinue
~~~

## Interpreting results and limits

- One ledger covers all selected models and cases. The default $0.50 total allows at most $0.40 projected spend. Smaller budgets retain 20%. The runner records each reservation before dispatch and never refunds it within that run. Each invocation creates a fresh ledger. Account for previous requests and lower the remaining external allowance before a rerun.
- The input reservation uses UTF-8 request-content bytes plus framing slack. It is a planning bound, not a vendor tokenizer. Output reservations include billable reasoning. The ledger uses full-price input and stops on unexpected cache writes, missing hosted usage, unexpected models or upstreams, or usage above a reservation. Unknown pricing blocks execution. Failed requests keep their reservation and are never retried by this runner.
- Provider-side caps are separate from the local ledger. Vendor meters can lag. Review actual enforcement, price tiers, and fees before making requests. The estimates cover inference, not taxes or credit purchase fees.
- Groq retains its strict chat defaults with retries disabled in this runner. OpenRouter uses an upstream allowlist and token-price caps. Ollama checks for installed models on localhost and does not download any. Providers may reject capability combinations. The runner reports the error without changing schema, provider, or model. Legacy single-provider environment variables still support a v3 dry plan.
- JSON syntax, schema validity, provider completion, and validator verdict are separate metrics. Anthropic summarized thinking is not used to infer a reasoning-token total. The local validation contracts remain authoritative when a provider requires a simpler wire schema.
- The review packet has random case IDs, source evidence, an independent rubric, and no explicit model or pipeline labels. Wording or malformed responses can still reveal architecture. Score before joining by case ID to measure false accepts, false rejects, and material omissions. Structured decisions include the referenced file/key scope. The fixed inference vocabulary still needs live human assessment.
