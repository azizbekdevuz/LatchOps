# Feature inventory

[한국어](./FEATURE_INVENTORY.md)

Taken from `apps/web/src/app` and the header on 2026-11-25. This is the surface that exists. It is not a claim that every control was clicked.

| Route | What it is | Auth |
|---|---|---|
| `/` | Marketing home. Links to Review, Capabilities, How it works, sign-in, and the incident room. | Public |
| `/review` | Recovery Review list. Demo actors, scenario open, CLI snapshot import. | Local demo actor, not NextAuth |
| `/review/[id]` | Evidence, explanation, decision, isolated run, audit. | Local demo actor |
| `/auth/signin` | Email, password, Google, Kakao. | Public |
| `/auth/signup` | Account creation form. | Public |
| `/auth/error` | NextAuth error page. | Public |
| `/dashboard` | Signed-in home. | NextAuth |
| `/history` | Signed-in incident history. | NextAuth |
| `/incident/[id]` | Signed-in incident room. | NextAuth |
| `/session/[id]` | Signed-in session view. | NextAuth |

Header controls: logo, Review, Capabilities, How it works, Sign in, Get started, and, at narrow width, Toggle navigation. Signed-in header adds Dashboard, History, and Sign out. Those signed-in items were not reached.

Review controls seen: actor switch (Minji, Jun, Seo), Open this conflict, scenario grid, snapshot JSON, Import snapshot, file picker. The detail room's approve, reject, explain, and run controls were not opened in this browser pass.
