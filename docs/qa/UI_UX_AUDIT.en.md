# UI audit

[한국어](./UI_UX_AUDIT.md)

Scope: the pages actually rendered on 2026-11-25. This is not a full WCAG audit and not a visual-regression suite.

## What held up

The home page uses the existing dark tokens and the wordmark. At 390px the document scroll width stayed 390, and the navigation collapsed behind Toggle navigation. The opened menu exposed Review, Sign In, and Get Started. Review copy distinguishes the local demo from the signed-in incident room, and it says the local model is offline instead of pretending an explanation is available.

Sign-in has labeled Email and Password fields and a visible Sign In button.

## What was not judged

Contrast ratios were not measured with a tool. Keyboard order was not walked after the first menu button. Reduced motion was not tested. Monaco, a conflict graph, and a three-way diff are not on these pages, so they were not reviewed. Signed-in dashboard and history never rendered, because the auth redirect left the test server.

## Change made

No visual code was changed in this pass.
