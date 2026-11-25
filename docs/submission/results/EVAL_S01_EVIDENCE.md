# S01 evidence record (generated)

Scenario S01 uses the checkout deploy.env conflict. Base, ours, and theirs below are the fixture files. The explanation path sees only the captured ours and theirs hunk. Base is unknown to that path.

| Key | Base (fixture, not in hunk) | Ours in evidence | Theirs in evidence | Evidence matches fixture | Base cited as fact |
|---|---|---|---|---|---|
| ENVIRONMENT | staging | production | staging | yes | no |
| HEALTHCHECK_PATH | /health | /healthz | /ready | yes | no |
| PORT | 8080 | 8443 | 8080 | yes | no |
| REPLICAS | 1 | 3 | 2 | yes | no |

Fact sheet version: 1. Branch: main. Merge in progress: true. Incoming name from merge message: release/checkout-api.
Conflict evidence: E6 snapshot.unmergedFiles[deploy.env].conflictBlocks[0].
Unknown: the pre-merge base values are not in the conflict hunk, so the original assignment is unknown | which side should be kept is not decided by the evidence

RAG pinned the conflict hunk: true. RAG evidence: E1, E2, E3, E4, E5, E6, E7, E8, E9, E10. RAG runbook: K1, K6, K12.
Deterministic draft (not a model): accepted. Unsupported key claims: 0/4.

Live model: blocked. Ollama at REVIEW_OLLAMA_URL or http://127.0.0.1:11434 did not accept a connection. GROQ_API_KEY and OPENROUTER_API_KEY are unset. An Anthropic key is configured and was not sent. This path has no LangChain or LangGraph workflow.
This file is not a model score.
