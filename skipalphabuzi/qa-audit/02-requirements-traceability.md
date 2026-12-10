# 02 — Requirements traceability matrix

**Source of requirements:** the original SkipAlphaBuzi brief (17 sections), plus later accepted scope: speed-to-lead, deliverability, revenue loop, go-live, Today, bulk actions and ICP editing. There is no Kiro or AIDC spec in the repository (searched for `*kiro*` and `*aidc*`), so the brief is the baseline.

**Status per requirement**
- **PASS:** implemented, with at least one passing automated test.
- **PARTIAL:** implemented with a confirmed gap or defect.
- **NOT IMPLEMENTED.**
- **NOT RUN:** exists but could not be verified here.

Test files are in `skipalphabuzi/test/`.

| # | Requirement | Implementation | Automated evidence | Status | Notes / defects |
|---|---|---|---|---|---|
| 1 | Autonomous discovery: providers, schedule, dedupe | `discovery.js`, `providers/{demo,osm,googlePlaces}.js`, `scheduler.js` | `live.test.js` (OSM/Google fixtures, mirror fallback, unsupported types), `core.test.js`; QA A1/A2 | PARTIAL | QA-002 dedupe merges unrelated businesses. QA-009 radius and result caps. Live providers NOT RUN from this container. Production shows OSM working (user screenshot, 75 found). |
| 2 | Geo intelligence: radius, ZIP, polygon, county/city, heatmap, clusters | `geo.js`, `discovery.territoryArea`, `/api/geo`, map view | `core.test.js` (radius, polygon); browser audit (map renders) | PARTIAL | 100-mi option is offered but not covered (QA-009). ZIP centroids are a fixed table plus live lookup. |
| 3 | Industry / NAICS classification with basis and confidence | `industries.js` | QA A3; `ai-eval.js` 18/25 | PARTIAL | QA-011 substring errors. QA-015 basis mislabelled "AI". |
| 4 | Buying signals with source, date, confidence, verification | `signals.js`, `enrich.js` | `core.test.js`, `deliverability.test.js` | PASS | Signals carry source and verification fields; demo signals are labelled. |
| 5 | Enrichment: website audit, contacts | `enrich.js`, `discovery.addContact` | `live.test.js` (website fixtures); QA A2 (no invented email) | PASS | No paid contact-enrichment provider. Contacts come only from listings and forms. |
| 6 | Explainable 0–100 score, gates, classes | `scoring.js` | `core.test.js` (gates, decay, breakdown) | PASS | Thresholds are configurable defaults, not industry standards. |
| 7 | 13-stage pipeline / Kanban | `pipeline.js`, pipeline view | `core.test.js`, `revenue.test.js`, `today.test.js` (bulk stage) | PASS | Mobile "Move to…" button exists. |
| 8 | Agents (scout, research, scoring, outreach, follow-up…) | `agents.js` | `core.test.js`, `sla.test.js` | PARTIAL | QA-001: agents reachable by a viewer through the assistant. |
| 9 | Outreach with human approval and compliance checks | `outreach.js` | `core.test.js`, `deliverability.test.js`; QA B1, H1 | PARTIAL | QA-007 double send. QA-008 stranded on error. QA-003/004 reply opt-outs. |
| 10 | Inbound capture: forms, chat, estimate, landing pages, embed | `inbound.js`, `public/embed.js` | `sla.test.js`, `today.test.js`; QA D1, S10 | PASS | XSS payloads are inert (browser audit). |
| 11 | Automation configuration | settings groups in `db.js`, `/api/settings` | `core.test.js` | PASS | |
| 12 | Executive dashboard | `analytics.js`, `/api/dashboard` | `core.test.js`; browser audit | PASS (functional) | Slow at 100k leads (QA-016). |
| 13 | Natural-language assistant | `assistant.js` | `core.test.js` (rules parser) | PARTIAL | QA-001. Claude path NOT RUN (no API key in the audit environment). |
| 14 | Learning / A-B testing | `learning.js`, `revenue.trainModel` | `revenue.test.js` | PASS | Model trains only at ≥ 200 closed deals; untested on real data. |
| 15 | Premium UI | `public/*` | browser audit, earlier screenshots | PARTIAL | QA-017 accessibility. |
| 16 | Architecture / data model (Postgres path) | `docs/ARCHITECTURE.md`, `db/postgres/001_init.sql` | none | NOT RUN | The Postgres DDL is not exercised by any test; the runtime is SQLite only. |
| 17 | Compliance: CAN-SPAM, suppression, consent, retention, erasure, audit log | `outreach.complianceCheck`, `scheduler.retentionPurge`, `/api/privacy/forget`, `audit_log` | `core.test.js`; QA H1 | PARTIAL | QA-013 erasure incomplete. QA-006/020 opt-out durability. QA-003. |
| L1 | Speed-to-lead SLAs | `sla.js`, `today.js` | `sla.test.js`, `today.test.js` | PASS | |
| L2 | Deliverability: verification, webhooks, circuit breaker, warm-up | `deliverability.js` | `deliverability.test.js`; QA S7 | PASS | Resend webhook live path NOT RUN (no real events). |
| L3 | Closed-loop revenue | `revenue.js` | `revenue.test.js` | PASS | |
| L4 | Go-live checklist and production hardening | `golive.js`, `seed.syncAdminFromEnv` | `bootstrap.test.js`, `live.test.js` | PASS | |
| L5 | Today page, bulk actions, saved views, ICP editing | `today.js`, `/api/leads/bulk`, `public/app.js` | `today.test.js` | PASS | |
| X1 | Role-based access control | `app.js` `atLeast()` | `rbac-probe.js` (every route × viewer/rep); QA S1 | PARTIAL | Route guards are correct. Bypass through the assistant (QA-001). No object-level ownership checks: any rep may edit any lead (a design choice; documented). |
| X2 | Authentication and session security | `security.js` | QA S3, S5, S8 | PARTIAL | QA-010, QA-014. |
| X3 | Multi-tenancy / white-label | none | none | NOT IMPLEMENTED | See report 07. |
| X4 | Licensing / billing / plan limits | none | none | NOT IMPLEMENTED | See report 08. |
| X5 | Native mobile app / PWA | responsive web only | browser audit (no overflow at 390 px; no manifest or service worker) | NOT IMPLEMENTED (native/PWA) | Responsive web is PASS. A responsive site is not a native app. |
| X6 | CRM sync (HubSpot/Salesforce), calendar OAuth, SMS sending | generic webhooks only (`/webhooks/booking`, `/webhooks/signals`) | `core.test.js` (webhooks) | NOT IMPLEMENTED | Generic webhooks can feed n8n, Zapier or Clay. |
| X7 | Business-registry sources (Secretary of State filings) | none | none | NOT IMPLEMENTED | "Recently opened" relies on provider data and signals. |
