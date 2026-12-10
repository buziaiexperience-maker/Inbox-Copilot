# 09 — Web and mobile readiness

Evidence: `scripts/browser-audit.cjs` → `evidence/browser-audit.json`. Chromium (Playwright), local demo server, desktop 1440×900 and iPhone 13 emulation.

| Area | Result |
|---|---|
| Responsive web: no horizontal page overflow at phone width, all 13 pages | **PASS** |
| Mobile pipeline moves without drag and drop ("Move to…") | PASS (earlier session, `today.test.js`) |
| JavaScript errors across all pages | PASS (none) |
| Native browser dialogs (prompt/confirm) | PASS (none; all in-app dialogs) |
| Installable PWA (manifest, service worker) | **NOT IMPLEMENTED** |
| Offline use / background sync | **NOT IMPLEMENTED** |
| Push notifications | **NOT IMPLEMENTED**. In-app notifications only |
| Native iOS or Android app | **NOT IMPLEMENTED**. A responsive website is not a native app |
| Accessibility (axe-core 4.10, WCAG 2 A/AA rules) | **FAIL** (QA-017). See below |

## Accessibility violations by page (count of affected nodes)
| Page | Critical | Serious | Moderate (mostly landmark/region) |
|---|---|---|---|
| today | 0 | 33 contrast | 59 |
| speed | 0 | 49 contrast | 44 |
| prospects | 0 | 106 contrast | 18 |
| pipeline | 0 | 187 contrast | 575 |
| revenue | 0 | 15 contrast | 23 |
| map | 1 (select without a name) | 5 contrast, 1 non-focusable scroll region | 29 |
| outreach | 0 | 36 contrast | 156 |
| health | 1 (unlabeled input) | 21 contrast | 26 |
| targeting | 0 | 12 contrast | 50 |
| agents | 0 | 13 contrast | 73 |
| dashboard | 0 | 22 contrast, 1 scroll region | 53 |
| setup | 0 | 11 contrast, 6 links distinguishable only by colour | 13 |
| settings | 3 (unlabeled input/selects) | 16 contrast, 1 link | 49 |

Most moderate items come from one cause: the app has no `<main>` landmark, so all content is "outside a region". Wrapping the view in `<main>` clears most of them. Contrast fixes are mostly one CSS token (muted text colour).

**Not tested:** screen-reader walkthrough (manual), keyboard-only full flow (manual), Safari and Firefox engines, real devices.
