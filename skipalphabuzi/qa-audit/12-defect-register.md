# 12 — Defect register

> **Update:** QA-001, 002, 003, 004, 005, 007, 008, 010, 013 and 014 were fixed after this register was written. See [17-remediation-status.md](17-remediation-status.md). The register below is the original baseline.

Audit date: 2026-12-10 · Commit audited: `53bc1ef` (main) · Environment: local container, isolated SQLite databases, no production access, no real email.

**Severity**
- **P0:** data loss, security breach or legal exposure in normal use. Blocks release.
- **P1:** a core workflow is wrong or unsafe. Fix before onboarding paying customers.
- **P2:** wrong or degraded behaviour with a workaround.
- **P3:** minor or hygiene issue.

**Status**
- **Confirmed:** reproduced by an automated test or script in this repository.
- **Observed:** seen in evidence output but not yet encoded as a test.

No P0 defect was found. The single-company deployment currently in use is not exposed to the cross-tenant risks of a multi-tenant product, because there is no multi-tenancy.

| ID | Sev | Area | Title | Status | Evidence |
|---|---|---|---|---|---|
| QA-001 | P1 | Security / RBAC | A viewer can run discovery and draft outreach through the assistant | Confirmed | `test/qa-audit.test.js` S2 |
| QA-002 | P1 | Data integrity | Dedupe by website domain merges unrelated businesses that use Facebook, Instagram, Linktree or Google Sites pages, and merges franchise branches | Confirmed | I1, I2; `evidence/ai-eval.txt` |
| QA-003 | P1 | Compliance | Reply opt-outs ("STOP", "Lose my number", "Don't email me") are not treated as unsubscribe requests, so the address is not suppressed | Confirmed | C4 |
| QA-004 | P1 | AI / compliance | "Please don't call me again" and "I don't have time to talk" are classified as **positive, meeting requested** | Confirmed | C3 |
| QA-007 | P1 | Outreach | Two simultaneous approvals of one draft send the email twice | Confirmed | B2 |
| QA-013 | P1 | Privacy | Erasure deletes the contact but leaves name, email and phone in plaintext in `inbound_submissions.payload` | Confirmed | P1 test; `evidence/erasure-check.txt` |
| QA-014 | P1 | Identity | There is no way to deactivate or remove a user, change or reset a password, or enrol in MFA | Confirmed | P2 test; route inventory |
| QA-016 | P1* | Scale | Lists, dashboard, map and revenue load every row into JavaScript. At 100k leads, p95 is 18 s under 20 concurrent users, the map payload is 20 MB, and the burst run ended in a connection reset | Observed | `evidence/scale-100k.txt` |
| QA-005 | P2 | AI | Referral replies ("I'll pass this along to…") are classified as declines and end the sequence | Confirmed | C5 |
| QA-006 | P2 | Compliance | Unsubscribe tokens are derived from `SESSION_SECRET`. Rotating it, or leaving it unset and restarting, invalidates every unsubscribe link already sent | Confirmed | H2 |
| QA-008 | P2 | Outreach | A provider error leaves the message in `approved` with nothing sent, and it cannot be approved again | Confirmed | B3 |
| QA-009 | P2 | Geography | Google search radius is capped at 50 km (31 mi) and returns 20 results per run. OSM is capped at 50 mi. The UI offers 100 mi with no tiling | Confirmed | G1; `providers/googlePlaces.js:34`, `osm.js:20` |
| QA-010 | P2 | Security | Sessions are stateless: logout does not revoke the token (valid for up to 12 h) | Confirmed | S4 |
| QA-011 | P2 | AI | Industry keywords match substrings: "Electric Avenue Hair Salon" → construction, "Taxi" → accounting, "Shoals Taxidermy" → property management. 7 of 25 samples are wrong | Confirmed | I3; `evidence/ai-eval.txt` |
| QA-012 | P2 | Security | No Content-Security-Policy or Strict-Transport-Security header | Confirmed | S9 |
| QA-017 | P2 | Accessibility | Serious colour-contrast failures on all 13 pages; unlabeled form controls (critical) on Map, Health and Settings; no `<main>` landmark | Observed | `evidence/browser-audit.json` |
| QA-020 | P2 | Compliance | The suppression list is keyed by HMAC with `DATA_ENCRYPTION_KEY`. If the key is lost or changed, previously opted-out people stop matching and could be emailed again | Observed (code review) | `src/security.js:45` |
| QA-015 | P3 | Transparency | Keyword classification is labelled "AI inference" although no model is involved | Confirmed | `src/industries.js:90` |
| QA-018 | P3 | Supply chain | `npm audit`: 2 moderate (uuid via node-cron); 0 high or critical | Observed | `evidence/npm-audit.txt` |
| QA-019 | P3 | Security | Rate limits are in memory and per process. They reset on restart and are not shared across instances. There is no per-account lockout | Observed (code review) | `src/security.js:79` |
| QA-021 | P3 | Cost | Google cost per request is a hard-coded list price ($0.035), not reconciled with billing | Observed | `providers/googlePlaces.js:10` |

\* QA-016 is P1 for a multi-customer or commercial launch. For the current single-company deployment, which holds hundreds of leads, it is P3: at 10k leads, single-request latency is ≤ 90 ms.

---

## Details

### QA-001: Viewer privilege escalation through the assistant (P1)
- **Repro:**
  1. Sign in as a `viewer`.
  2. Make sure at least one lead is in stage `qualified` with no outreach.
  3. `POST /api/assistant {"text":"draft outreach emails for my top 3 leads"}`.
- **Expected:** 403, or a read-only answer. Viewers get 403 on `POST /api/leads/:id/outreach` and `POST /api/discover`.
- **Actual:** drafts are created. "Find dentists near 27610" also runs live discovery, which can incur Google Places charges.
- **Files:** `src/assistant.js` (`execFor`, `ask`), `src/app.js:386`.
- **Root cause:** the assistant's tools run with no role check. Only `confirmAction` is guarded (rep).
- **Remediation:** pass the role into `execFor` and require `rep` for `discover_businesses`, `draft_outreach` and every `request_*` tool. Return a "your role can't do that" note instead.
- **Acceptance:** S2 passes with its `todo` removed; a rep can still draft.

### QA-002: Dedupe merges unrelated businesses (P1)
- **Repro:** ingest "Joe's Plumbing" (website `facebook.com/joesplumbing`), then "Smile Bright Dental" (website `facebook.com/smilebrightdental`), 15 mi apart.
- **Expected:** two businesses.
- **Actual:** one business. The second record's signals and contacts attach to the first. Franchise branches sharing `sportclips.com` merge the same way.
- **Impact:** silent data loss, and outreach can be addressed to the wrong business. Many small businesses list a Facebook page as their website in OSM and Google data.
- **Files:** `src/discovery.js:30,39-40`.
- **Remediation:**
  - Never use social, link-in-bio or website-builder hosts as a dedupe key: facebook.com, instagram.com, linktr.ee, sites.google.com, business.site, wixsite.com, square.site, yelp.com and similar.
  - Require domain **and** (same normalised name, or distance < 0.25 mi) before merging.
  - Keep a merge log and add an "unmerge" action.
- **Acceptance:** I1 and I2 pass. The existing dedupe tests in `core.test.js` and `live.test.js` still pass.

### QA-003 / QA-004 / QA-005: Rules reply classifier (P1, P1, P2)
- **Repro:** see `qa-audit/eval/replies.json` and `scripts/ai-eval.js`. Overall result: 27/40 (68%) on the product's 5 classes, on an adversarial, auditor-labelled sample.
- **Harmful errors:**
  - Two decline or opt-out replies are classified *positive*. `\bcall\b` and `\btalk\b` trigger "meeting requested" even after "don't".
  - 3 of 6 unsubscribe phrasings are missed. Bare "STOP" → neutral, so the sequence continues.
- **Files:** `src/outreach.js:263-271` (rules), and `REPLY_TOOL` (5 classes only).
- **Remediation:**
  1. Run negation and opt-out rules **before** positive rules ("don't|do not|never … call|email|contact", "stop", "lose my number", "leave me alone").
  2. When a decline mentions contact, treat it as an opt-out and suppress.
  3. Add `referral`, `objection_timing`, `objection_budget`, `info_request` and `pricing_question` classes, mapped to stage actions.
  4. On low confidence, route to a human review queue instead of auto-advancing.
- **Acceptance:** C3, C4 and C5 pass. Zero opt-out → positive errors on the eval set, and ≥ 90% accuracy on a human-reviewed set of at least 200 real replies.

### QA-007: Double send on concurrent approval (P1)
- **Repro:** `Promise.all([approveOutreach(id), approveOutreach(id)])` with a 50 ms provider latency → 2 provider calls.
- **Root cause:** the status check happens, then the code awaits verification, then sets the status. There is no atomic claim.
- **Remediation:** claim atomically with `UPDATE outreach SET status='sending' WHERE id=? AND status='pending_approval'`, check `changes === 1`, and pass a provider idempotency key (`Idempotency-Key: outreach-<id>`).
- **Acceptance:** B2 passes.

### QA-008: Provider error strands the message (P2)
- **Remediation:** on a provider error, set `status='send_failed'` with the error, allow retry from the UI, and alert the approver.
- **Acceptance:** B3 passes; a retry after a transient 503 sends exactly once.

### QA-006 / QA-020: Opt-out durability depends on secrets (P2)
- **Remediation:**
  - Derive unsubscribe tokens from a dedicated `UNSUBSCRIBE_SECRET`, persisted in the DB on first start, or store a random token per outreach row.
  - Accept tokens from previous secrets.
  - For suppression, also store a non-reversible hash under a stable, separately persisted salt, or warn loudly at startup when the encryption key changes and existing hashes stop matching.
- **Acceptance:** H2 passes; a key-change test shows previously suppressed addresses are still blocked.

### QA-009: Coverage radius (P2)
- **Remediation:**
  - Tile large circles into ≤ 30 mi cells for Google and ≤ 25 mi cells for OSM.
  - Paginate Text Search, or run one search per industry.
  - Show "searched X of Y mi, Z results (provider cap)" in the discovery summary.
- **Acceptance:** G1 passes; the discovery summary reports the area actually covered.

### QA-010 / QA-014: Sessions and identity (P2, P1)
- **Remediation:**
  - Add a `sessions` table (id, user, created, revoked) and a session version per user, incremented on logout-all, password change and deactivation.
  - Add `users.disabled_at`, `DELETE /api/users/:id` (soft) and password change/reset.
  - Optional TOTP MFA for admins.
- **Acceptance:** S4 and P2 pass. A disabled user receives 401 on the next request.

### QA-013: Incomplete erasure / plaintext PII (P1)
- **Remediation:**
  - Encrypt `inbound_submissions.payload`.
  - On erasure, delete or redact submissions, outreach `response_text` and greeting names, and activities containing the email. Record a hashed erasure receipt.
- **Acceptance:** the P1 test passes, and a full-table scan for the erased email, name and phone finds nothing.

### QA-016: Scale (P1 for commercial)
- **Root cause:** `/api/leads`, `/api/dashboard`, `/api/pipeline`, `/api/revenue` and `/api/geo` select all leads and filter or aggregate in JS. SQLite is single-writer and the Node event loop is single-threaded.
- **Remediation:**
  - Push filters and aggregates into SQL, with indexes on (stage, score) and (industry), and FTS5 for text search.
  - Make the map server-side clustered or tiled.
  - Cache dashboard aggregates for 60 s.
  - For SaaS, move to Postgres. The DDL already exists in `db/postgres/001_init.sql`.
- **Acceptance:** at 100k leads with 20 concurrent users, p95 < 1 s for the list and dashboard, and the map payload < 1 MB.

### QA-011 / QA-015: Industry classification (P2, P3)
- **Remediation:**
  - Match keywords on word boundaries.
  - Add negative keywords (salon ≠ electric, taxi ≠ tax).
  - Prefer provider categories.
  - Label the basis "name keywords" rather than "AI inference". When Claude is configured, an actual model pass can be labelled AI.
- **Acceptance:** I3 passes; ≥ 90% on a human-reviewed set of at least 300 real records.

### QA-012: Security headers (P2)
- **Remediation:**
  - Add `Content-Security-Policy: default-src 'self'; img-src 'self' data: https://*.tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'`. Inline styles are used today.
  - Add `Strict-Transport-Security: max-age=31536000` when the request is secure.
- **Acceptance:** S9 passes.

### QA-017: Accessibility (P2)
- **Remediation:**
  - Darken muted text tokens to at least 4.5:1.
  - Add `aria-label`s to the unlabeled selects and inputs on Map, Health and Settings.
  - Wrap the view in `<main>`.
  - Make scrollable regions focusable.
- **Acceptance:** zero critical or serious axe violations on all 13 pages (`scripts/browser-audit.cjs`).
