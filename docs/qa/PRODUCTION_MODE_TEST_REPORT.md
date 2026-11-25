# Production-mode test report

Date: 2026-11-25. Machine: Windows. Browser: the Cursor-owned Chromium tab. Firefox, WebKit, Chrome-outside-Cursor, and Edge were not run. Playwright was not run. axe-core was not run.

## Server

Command, from `apps/web`:

`pnpm exec next start -H 127.0.0.1 -p 3020`

Build command, before that:

`pnpm --filter @latchops/web build`

The build exited 0. The server printed `Ready in 372ms` and stayed on `127.0.0.1:3020`. It was stopped after this pass. No customer database or the Trainium host was contacted.

## What loaded

| Check | Result |
|---|---|
| `/` title and h1 | Rendered. Desktop width 1905 had no horizontal overflow. Width 390 had no horizontal overflow. |
| Mobile nav | Toggle navigation expanded and showed Review, Sign In, and Get Started. |
| `/review` | Rendered. Demo actors Minji, Jun, and Seo were visible. Copy said the local model is offline and review still works. `Open this conflict` was disabled before the actor loaded and enabled after. It was not clicked. |
| `/auth/signin` | Email, password, Sign In, Google, and Kakao rendered. The form was not submitted. Google and Kakao were not clicked. |
| `/auth/signup`, `/auth/error` | HTTP 200. The browser did not stay on them long enough for a layout pass. |
| `/dashboard`, `/history` | HTTP 307 to `http://localhost:3000/auth/signin`. The browser then showed a network error because nothing was listening on port 3000. |
| `/no-such-page` | HTTP 307 as well. Unauthenticated unknown pages are handled by the auth middleware, not as a visible 404. |

## Not exercised in the browser

Creating S01, approving, isolated execution, explanation failure, and the uncertain state were not clicked through this production server. Those paths are covered by `scenarios.e2e.test.ts` against the service, which is a different process from this production server. No signed-in NextAuth session was created. No second tenant was available.

## Defect

Auth redirects use `http://localhost:3000` even when the process is bound to port 3020. A production origin that is not that exact URL will send people to the wrong host. Set `AUTH_URL` to the real origin before a public start. This pass did not change that environment value.
