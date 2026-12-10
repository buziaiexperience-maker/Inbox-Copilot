# 17 — Remediation status (Phases 1–3, 2026-12-10)

> **Latest:** see "Phase 3 (P3 defects)" at the end. Current result: `npm test` = **107 tests, 107 pass, 0 fail, 0 todo**; root tests 5/5 (`evidence/tests-after-p3.txt`); `npm audit`: 0 vulnerabilities. The Phase 1 table below is kept as recorded; rows marked Open there are updated in the Phase 2 section.

The owner authorised fixing the P1 defects and merging them. The baseline results in reports 01–16 are preserved as recorded and have not been rewritten; this file records what changed afterwards.

**Tests:** `npm test` reports **101 tests: 97 pass, 0 fail, 4 todo**. The 64 original tests still pass. Every fixed defect's test now runs as a normal test, with its `todo` flag removed and its assertions unchanged. One test-harness change was made: helper logins now use distinct test IP addresses, because the suite's own sign-ins were tripping the per-IP login limiter. S8 still tests that limiter directly.

| ID | Sev | Status | Fix | Verified by |
|---|---|---|---|---|
| QA-001 | P1 | **Fixed** | Assistant tools that change data or spend money (discover, draft, request send or stage move) need the rep role. Viewers get a plain "your role can only view" answer, and Claude is not offered those tools for viewers | S2 (viewer blocked), S12 (rep still works), RBAC probe re-run (`evidence/rbac-probe-after-fix.txt`) |
| QA-002 | P1 | **Fixed** | Social, directory and mailbox domains (Facebook, Instagram, Linktree, Google Sites, Yelp, Gmail, Comcast and others) are no longer used as identity. A shared website domain merges only when the records are within 0.25 mi or, without coordinates, have the same name. Inbound email-domain matching uses the same list | I1, I2 (no false merge), I4 (true duplicate still merges), existing dedupe tests |
| QA-003 | P1 | **Fixed** (rules) | Opt-out patterns run first: STOP, lose my number, don't email or contact me, delete my info, opt me out, remove us from… | C4 |
| QA-004 | P1 | **Fixed** (rules) | Declines that mention calling or time are checked before interest; "call" or "talk" after "don't" no longer means interest | C3 |
| QA-005 | P2 | **Fixed** (rules) | Referrals and "not now" replies are neutral (sequence continues) with a follow-up summary | C5 |
| QA-007 | P1 | **Fixed** | Atomic claim (`pending_approval → sending`) before any work; provider `Idempotency-Key: outreach-<id>` | B2 |
| QA-008 | P2 | **Fixed** | On a provider error the draft returns to the approval queue with a "Last send attempt failed…" warning, plus a notification and an activity entry. Approving again retries, and the idempotency key prevents a duplicate | B3, B4 |
| QA-013 | P1 | **Fixed** | Inbound payloads are AES-GCM encrypted, and existing plaintext rows are encrypted automatically at startup. Erasure (`src/privacy.js`): <ul><li>deletes contacts and form submissions</li><li>erases the person's own reply text and the signals copied from it</li><li>redacts their email, name, phone and first-name greeting in outreach, activity, signals, notifications and individual-inquiry business records</li><li>keeps the suppression hash and writes an audit entry</li></ul> | P1, P4, P5 |
| QA-014 | P1 | **Fixed** | Admins can disable (soft) and re-enable users. Disabling signs the user out at once, blocks sign-in, and reassigns their open leads, tasks and deadlines to the admin. Admins can reset passwords. Every user can change their own password. You can't disable yourself or the last admin. Disabled users are excluded from assignment. A Settings UI was added (browser-verified) | P2, P3 |
| QA-010 | P2 | **Fixed** | Per-user session version: logout, password change and deactivation revoke existing cookies. Existing cookies issued before this release stay valid until they expire, so no forced sign-out | S4, P3 |
| QA-016 | P1* | **Open** | Scale. P1 only for a multi-customer launch; Phase 3 | — |
| QA-006, 009, 011, 012, 015, 017–021 | P2/P3 | **Open** | Phase 2 | 4 remaining todo tests |

MFA (part of the original QA-014 remediation note) is **not** implemented yet; it is in Phase 2.

## Reply classifier: honest re-measurement
- **Original 40-reply set: 40/40 after the fix.** This set was used while developing the fix, so the score is **not** an independent measure.
- **New held-out set of 25 replies** (`eval/replies-holdout.json`), written before it was run and run **once** before any further change: **17/25 (68%)**. No opt-out or decline was classified as positive. Unsubscribe recall was 4/6. Evidence: `evidence/ai-eval-holdout-after-fix.txt`.
- Broader generic opt-out patterns were added after that run, so the held-out set is now also "seen". A fresh, human-labelled sample of real replies is still required (report 04).
- **Practical guidance:** keep reading replies that come back as neutral. The rules engine leaves anything unclear as neutral ("read it and decide"), and it never sends anything automatically.

## Go / No-Go update
- **Own use:** GO. The conditions in report 16 on double-clicking Approve, viewer accounts and Facebook-page merges no longer apply. Keep backing up `SESSION_SECRET` and `DATA_ENCRYPTION_KEY` (QA-006/020 are still open), and keep skimming neutral replies.
- **Adding team members:** GO, now that offboarding and session revocation exist. MFA is recommended before adding many users.
- **SaaS / white-label:** still NO-GO (reports 07, 08, 10).

## Phase 2 (P2 defects)

The owner authorised the P2 items. Each defect test had its `todo` flag removed. Two tests were **changed**, and both changes are recorded here so nobody has to take them on trust:
- **S9 (headers):** HSTS is now checked on a request that arrives through the HTTPS proxy (`X-Forwarded-Proto: https`). Browsers ignore HSTS over plain HTTP, and the app is only served over HTTPS on Render, so sending it on HTTP would prove nothing. The assertion also became stricter: it now requires `script-src 'self'` without `'unsafe-inline'`, plus `frame-ancestors 'none'` and `object-src 'none'`.
- **G1 (search coverage):** the old test checked a single radius value. It was replaced with a **stronger** geometric assertion: every point of a 2-mile grid over the 50-mile circle, boundary included, must fall inside some searched tile, and no tile may exceed the provider limit.

New tests: H3, H4 and H5 (opt-out durability).

| ID | Sev | Status | Fix | Verified by |
|---|---|---|---|---|
| QA-006 | P2 | **Fixed** | Unsubscribe links are signed with their own secret, generated once and stored in the database, so rotating `SESSION_SECRET` no longer breaks them. Links already sent (signed with the session secret) still verify while that secret is unchanged | H2, H5 |
| QA-020 | P2 | **Fixed** | Suppression entries also store a hash keyed by a database-held secret, so opt-outs survive a change of `DATA_ENCRYPTION_KEY`. Existing entries are upgraded at startup when the address is still stored. A key change is detected by fingerprint: the app warns at startup and Go-live shows a failing "Encryption key unchanged" check | H3, H4 |
| QA-012 | P2 | **Fixed** | Content-Security-Policy on every HTML response. Scripts are limited to `'self'` plus the hash of the one inline theme script, with `frame-ancestors 'none'` and `object-src 'none'`. Landing pages get a separate policy. HSTS (180 days) is sent over HTTPS. Browser run: 0 CSP violations | S9, browser scan |
| QA-009 | P2 | **Fixed** | Large territories are searched as a grid of overlapping tiles: up to 30 mi each for Google, max 25 tiles, and up to 50 mi each for OSM. Results are de-duplicated. When the tile cap is reached, the run notes that coverage is partial | G1 |
| QA-011 / QA-015 | P2 | **Fixed** (rules) | Industry keywords match whole words (no more "agency" inside "Insurance Agency" or "spa" inside "Spanish"). Longer phrases outweigh generic words. Common trades, legal, faith and nonprofit terms were added. The basis label now reads "keyword inference from name/description (not AI)" | I3, industry eval |
| QA-017 | P2 | **Fixed** (automated scope) | <ul><li>Contrast: theme-aware "ink" colours, darker secondary text, button text colour per theme</li><li>Landmarks: `<header>` and `<main>`</li><li>Labels for unlabeled inputs, selects and textareas</li><li>Keyboard-focusable scrollable tables, visible focus rings, underlined in-text links</li></ul> | axe scan (`evidence/a11y-after-fix.txt`) |

### Honest caveats
- **Industry classification:** on the original 25-business set, 24/25 (the "Homes for Pets Animal Rescue" label disagreement remains, and the label was not changed to fit). On a new 35-business hold-out set, 35/35, run once (`evidence/industry-eval-after-fix.txt`). The same author wrote the hold-out set shortly before writing the rules, so it is **not fully blind**. A human-labelled sample of real discovered businesses is still needed.
- **Accessibility:** axe-core reports 0 issues at every impact level, in both themes, on all routes, the drawer, the dialog, a landing page and the unsubscribe page. Automated tools catch only part of WCAG. Manual screen-reader, keyboard and zoom testing has **not** been done, so this is not a WCAG conformance claim.
- **Cost of wider searches:** tiling means a 50-mile Google search now makes up to 9 requests (about $0.32 at the current list price, up from about $0.035), and a 100-mile search up to 25 requests. Territories up to 30 miles still use one request. The run summary shows the tile count.
- **Opt-outs whose address is no longer stored anywhere** keep only the old keyed hash. They match only while `DATA_ENCRYPTION_KEY` is unchanged, which is why the key-change check exists. Keep backing up both secrets.

### Still open
- **QA-016:** scale. P1 only for a multi-customer launch.
- **MFA:** not implemented.
- **P3 items:**
  - QA-018: `npm audit` reports 2 moderate issues (uuid via node-cron)
  - QA-019: rate limits are in-memory, per instance
  - QA-021: the Google price is hard-coded

### Go / No-Go after Phase 2
- **Own use:** GO, unchanged. The secret-backup warning is now less critical, because opt-outs and links survive secret rotation.
- **Team members:** GO. MFA is recommended before adding many users.
- **SaaS / white-label:** still NO-GO (reports 07, 08, 10, and QA-016).

## Phase 3 (P3 defects)

The owner authorised the P3 items.

| ID | Sev | Status | Fix | Verified by |
|---|---|---|---|---|
| QA-018 | P3 | **Fixed** | `node-cron` upgraded 3.0.3 → 4.6.0, which has no dependencies, so the vulnerable `uuid` is gone. The scheduler API calls used (`validate`, `schedule` with timezone, `stop`) were checked by hand: a job fired every second and stopped cleanly | `evidence/npm-audit-after-fix.txt` (0 vulnerabilities), full test suite |
| QA-019 | P3 | **Fixed** | Sign-in and public-form limits are stored in the database, so they survive restarts and are shared by every process using it. New per-account lockout: after 10 failed sign-ins in 15 minutes from any mix of addresses, that account is locked for 15 minutes. The lockout applies to unknown emails as well, so it reveals nothing about which accounts exist. Accounts are stored as keyed hashes, not addresses. A successful sign-in or an admin password reset clears it. The per-user API limit (600/min) stays in memory on purpose, to avoid a database write on every request | S13, S14 (written first as `todo`; baseline failures in `evidence/qa-019-baseline.txt`), S8 |
| QA-021 | P3 | **Fixed** | The Google Places price is a setting (Settings › Automation, "Google Places cost per request"). It defaults to the $0.035 list price and is validated (0–1 USD). The logged cost note shows the price used and says it is an estimate. Browser-checked: the field renders, saves and has no accessibility violations | C9 (new) |

Also fixed during the browser check: the "Saved" toast sat outside any landmark and was not announced to screen readers. It is now a polite live `status` region. The earlier accessibility scan missed it because the toast only appears after an action.

**Honest notes:**
- The C9 test was written alongside the fix, not before it, so it has no recorded failing baseline. The hard-coded constant is still visible in the git history.
- The lockout can be used to lock someone out for 15 minutes by guessing wrong on purpose, which is the usual trade-off of account lockout. An admin can lift it by resetting the password.
- The price setting is still an estimate. It is not reconciled with Google billing, and free monthly usage is not modelled.

### Still open after Phase 3
- **QA-016:** scale. P1 only for a multi-customer launch.
- **MFA:** not implemented.
