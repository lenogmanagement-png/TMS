# Dark-Mode Visual Regression Suite

## Overview

This suite captures full-page screenshots of every major route (and key
interactive overlays) in dark mode and compares them against committed baselines.
A pixel diff above the configured `maxDiffPixels: 200` threshold fails the test,
catching unintended visual regressions before they reach production.

## Running the suite

```bash
# Run against stored baselines
pnpm --filter @workspace/task-manager run test:dark

# Regenerate baselines after intentional UI changes
pnpm --filter @workspace/task-manager run test:dark:update
```

## Why external CDN requests must be blocked

The app's `index.html` links to Google Fonts
(`fonts.googleapis.com` / `fonts.gstatic.com`) for the Inter typeface.
During a Playwright run the browser would normally fetch those resources from
the network.  This creates two failure modes:

1. **Silent false-pass on CDN outage** – if the font request fails (flaky
   network, offline CI, CDN hiccup), Chromium falls back to a system font.
   The visual difference is small — well within `maxDiffPixels: 200` — so the
   comparison passes even though the rendered page looks wrong.  A baseline
   regenerated under these conditions silently encodes the wrong font.

2. **Baseline drift between environments** – developer machines and CI runners
   use different system fonts.  If one environment can reach the CDN and another
   cannot, baselines generated on one machine will not match screenshots taken
   on another.

**The fix:** every test calls `blockExternalCdns(page)` (via `mockAllApis`)
before navigation.  This uses `page.route()` to abort any request matching the
following patterns:

| Pattern | Reason |
|---|---|
| `**/fonts.googleapis.com/**` | Google Fonts CSS stylesheet |
| `**/fonts.gstatic.com/**` | Google Fonts binary font files |
| `**/cdn.jsdelivr.net/**` | Common JS/icon CDN |
| `**/cdnjs.cloudflare.com/**` | Common JS/CSS CDN |
| `**/unpkg.com/**` | npm package CDN |

With CDN requests aborted, the browser always renders using the CSS-defined
fallback font stack.  Every environment sees the same glyphs, baselines are
stable, and a real font-load regression (e.g. the `<link>` tag is removed from
`index.html`) will produce an intentionally large pixel diff that requires a
manual baseline update.

## Structure

| File | Purpose |
|---|---|
| `dark-mode.spec.ts` | Resting-state screenshots — one per major page/route |
| `dark-mode-overlays.spec.ts` | Interactive overlay screenshots (dialogs, dropdowns, tooltips) |
| `offline-sync.spec.ts` | Offline sync behaviour tests (non-visual) |
| `snapshots/` | Committed baseline PNG files — do not edit by hand |
| `report/` | Last HTML test report (gitignored) |

## Route mocking

All API calls are intercepted and fulfilled with deterministic fixture data so
pages render without a live backend.  Playwright evaluates routes in **LIFO**
order (last registered = first matched), so generic wildcard handlers
(`**/api/tasks**`) are registered **first** and specific sub-routes
(`**/api/tasks/stats`) are registered **last** to ensure correct precedence.

## Regenerating baselines

Run `test:dark:update` after any intentional UI change (theme token tweak, layout
change, new component) and commit the updated PNG files alongside the code
change.  Always review the diff visually before committing to confirm the
change is expected.
