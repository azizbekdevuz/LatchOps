# Runtime log audit

[한국어](./RUNTIME_LOG_AUDIT.md)

Production process: `pnpm exec next start -H 127.0.0.1 -p 3020`, started 2026-11-25.

## Server stdout

The process printed Next.js 16.2.2, `Local: http://127.0.0.1:3020`, and `Ready in 372ms`. Through the page loads and the HTTP status checks, it did not print an exception, a Prisma error, or a failed request. The log was read again before the process was stopped.

The production build, earlier in the same session, still warns that `metadataBase` is unset and falls back to `http://localhost:3000`, and that the `middleware` file convention is deprecated. Those warnings were not treated as passing. `metadataBase` is the same class of problem as the auth redirect: generated absolute URLs assume port 3000.

## Browser

The Cursor browser rendered `/`, `/review`, and `/auth/signin`. After requesting `/dashboard`, the tab became `chrome-error://chromewebdata/` because the 307 Location pointed at port 3000. No console-error export was captured; this environment did not attach a console listener before navigation. Failed network calls were not listed one by one. The visible failure is the dead redirect.

## Secrets

Auth response cookies were present on the 307 responses. They are not copied here.
