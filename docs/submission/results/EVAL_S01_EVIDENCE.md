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

Retrieval: pinned conflict included=true. RAG evidence: E1, E2, E3, E4, E5, E6, E7, E8, E9, E10. RAG runbook: K5, K6, K12.
Fact-sheet evidence outside that mode's context: direct 0, RAG 0.
Crowding probe: 24 irrelevant documents, top 6. Pinned retrieval of PORT=7171: true. BM25-only retrieval: false.
Deterministic grounding fixture: accepted. Unsupported key claims: 0/4. countsAsModelEvaluation=false.

LLM accuracy: evaluated. countsAsModelEvaluation=true.
Provider: groq. Model: openai/gpt-oss-20b. Settings: temperature 0, seed 7, maxOutputTokens 4096, reasoningEffort low.
- direct: validation=accepted; unsupported key claims=0/6; latencyMs=1444; prompt tokens 2509; output tokens 627; evidence=E1, E2, E3, E4, E5, E6, E7, E8, E9, E10; error=none; countsAsModelEvaluation=true.
  rejection: none.
  rejected claims: none.
- rag: validation=accepted; unsupported key claims=0/2; latencyMs=1088; prompt tokens 2026; output tokens 564; evidence=E1, E2, E3, E4, E5, E6, E7, E8, E9, E10; error=none; countsAsModelEvaluation=true.
  rejection: none.
  rejected claims: none.
