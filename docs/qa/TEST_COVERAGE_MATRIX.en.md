# Test coverage matrix

[한국어](./TEST_COVERAGE_MATRIX.md)

Status words: **pass** means this session observed it. **service** means an automated test outside the production browser covers it. **not run** means this session did not do it.

| Feature | Automated | Production browser | Result |
|---|---|---|---|
| S01–S21 isolated review | `scenarios.e2e.test.ts` 44 passed on 2026-11-25 | not run | service |
| Stale heartbeat then renewal | same file | not run | service |
| Owner token fence | same file | not run | service |
| Deadline cancels before Git | same file | not run | service |
| Live `git hash-object --stdin` abort | state-engine runner, 46 passed | not run | service |
| Home page render | none | `/` at 1905 and 390 | pass |
| Mobile nav opens | none | Toggle navigation | pass |
| Review list render | none | `/review`, model-offline copy, Open this conflict enables | pass |
| Review detail, approve, run | e2e service | not run | service |
| Sign-in form render | none | `/auth/signin` | pass |
| Sign-in submit, Google, Kakao | none | not run | not run |
| Dashboard and history while signed out | none | HTTP 307 to port 3000, browser error | fail |
| Signed-in incident room | none | not run | not run |
| Playwright projects, axe, Firefox, WebKit | none | not run | not run |
| macOS and Linux runners | none | not run | not run |
| Groq or a new model sample | none | not run | blocked, no key |

The 44 scenario tests and the state-engine suite were run before this browser pass. They did not use the production server on port 3020.
