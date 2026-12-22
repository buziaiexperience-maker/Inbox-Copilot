# SkipAlphaBuzi

**AI-powered hyperlocal lead generation, sales intelligence and conversion platform.**
It discovers local businesses inside your territories, verifies and enriches them, detects buying
signals with sources, scores every prospect with an explainable 0–100 score, drafts personalized
outreach for human approval, and learns from what actually converts.

![Executive dashboard](docs/screenshots/dashboard.png)

| Prospect intelligence card | Geo intelligence | Assistant |
|---|---|---|
| ![](docs/screenshots/drawer.png) | ![](docs/screenshots/map.png) | ![](docs/screenshots/assistant.png) |

> Screenshots use **demo mode**: every business and result shown is synthetic and badged **DEMO**.

## Quick start

```bash
cd skipalphabuzi
npm install
npm run demo                # http://localhost:4000 — admin@skipalphabuzi.local / demo
npm test                    # 50 tests: scoring, dedupe, compliance, RBAC, assistant, inbound, speed to lead, deliverability, revenue
```

For real use: copy `.env.example` to `.env`, set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SESSION_SECRET`,
`DATA_ENCRYPTION_KEY`, `PUBLIC_BASE_URL`, keep `DEMO=0`, then add a territory and run discovery.
OpenStreetMap discovery works with no key; add `GOOGLE_PLACES_API_KEY` and `ANTHROPIC_API_KEY` for
richer data and AI-written profiles/outreach. Requires Node 22.13+ (uses built-in `node:sqlite`).

Docker: `docker build -t skipalphabuzi . && docker run -p 4000:4000 -v sab:/data --env-file .env skipalphabuzi`

## What's in the MVP

| Area | Delivered |
|---|---|
| **Autonomous discovery** | Territory-driven discovery on a schedule with daily quality targets; providers: OpenStreetMap (real, open data), Google Places (API key), synthetic demo; CSV import; webhook ingest for n8n/Clay/Apollo. Dedupe by external ID, domain, name+ZIP, phone and proximity; merges sources, never overwrites |
| **Hyperlocal geo** | ZIP, multiple ZIPs, city/county/state, custom polygon districts, lat/lng, 5/10/15/25/50/100-mile radius; map with lead markers, density heatmap, opportunity clusters, territory & ZIP performance, underserved-market ranking, competitor concentration (labeled with its basis) |
| **Industry segmentation** | 14 industries, 29 subindustries, NAICS codes; classification from NAICS → provider tags → keywords with confidence; ICPs with size, age, distance, needs and deal value |
| **Buying signals** | 28 signal types in four categories (verified intent, engagement, trigger event, inferred need), each with timestamp, source, URL, confidence and verification; real website audit (HTTPS, mobile, copyright year, CMS/jQuery age, speed, booking/contact forms) |
| **Enrichment** | Profile where each field is labeled Verified / Estimate / AI inference / Unknown; pain points, recommended services and outreach strategy (Claude or rules) |
| **Scoring** | 10 weighted factors (configurable, sum 100), time-decayed signals, evidence gates (warm/hot need intent or engagement), full explanation + next best action, auto re-score on new evidence |
| **Speed to lead** | Response deadlines per signal type (e.g. consultation request 5 min, positive reply 1 h), optional business hours, least-loaded auto-assignment, live countdowns, escalation to managers with urgent tasks, admin-approved instant acknowledgement (never counts as a response), conversion by response time, per-owner response stats |
| **Deliverability & data quality** | Email checks before approval (format, disposable domains, mail server), bounce/complaint webhooks (Resend, signature-verified, or generic) that suppress bad addresses and complainers, automatic pause when hard-bounce or spam-complaint rates exceed limits, warm-up send ramp, sending-domain checks (SPF, DKIM, DMARC, MX, one-click unsubscribe), 0–100 record quality score, closed-business detection |
| **Closed-loop revenue** | Score frozen at qualification and checked against outcomes (accuracy, win rate by score band, out-of-order alerts), standard lost reasons with recommendations, revenue and cost per won deal by source, territory, industry, ZIP, ICP, campaign, message variant and owner, stage-to-stage conversion and time in stage with bottleneck detection, and scoring weights learned from your own closed deals (applied only if they beat the current ones on held-out deals) |
| **Pipeline** | 13-stage drag-and-drop Kanban, event-driven auto-progression (forward-only), manual pinning, required lost reasons, values, owners, tasks, timelines, stalled alerts, probability-weighted forecast |
| **Outreach** | Personalized drafts from real signals, compliance gate (CAN-SPAM address, unsubscribe, suppression, frequency caps), manager approval, manual or Resend sending, reply classification, auto-stop on decline/opt-out, follow-up sequences, A/B variants with significance testing |
| **Inbound** | Embeddable widget for any site incl. B12: consultation, booking, assessment (with score), pricing calculator, resource download, newsletter, AI chat qualifier; industry × ZIP landing pages; consent + UTM capture; auto-enrich and route |
| **Dashboard** | All 18 requested metrics, filters (date, industry, ZIP, demo/live), drill-down to leads, CSV export, activity feed, agent performance |
| **Assistant** | Natural-language requests via Claude tool use (or rules parser) covering all 10 example requests; sends and bulk changes require confirmation |
| **Agents** | Discovery, geographic research, classification, enrichment, intent, qualification, outreach, follow-up, scheduling, conversion optimization — all logged |
| **Learning** | Smoothed win rates by industry/ZIP/source feed scoring; insights; A/B winners only with sufficient sample and p < 0.05 |
| **Platform** | RBAC (viewer/rep/manager/admin), audit log, AES-256-GCM PII encryption, keyed suppression hashes, rate limiting, retention purge, erasure requests, light/dark, responsive to phone width |

## Honesty rules

- Demo data only appears with `DEMO=1`, is visibly badged, uses fictional names/`.example` domains/555-01xx
  numbers, can be filtered out of every view, and can never be emailed.
- Metrics are computed from stored records. Cost metrics show "—" until costs exist; population density
  shows "not loaded" until Census data is provided.
- Website checks fetch one page per business, respect `robots.txt`, and never log in or bypass restrictions.

## Documentation

- **[Go live with real prospects (Render)](docs/GO-LIVE.md)** — step-by-step, plus the in-app *Go live* checklist

- [System architecture, agents, integrations, B12 native vs. backend](docs/ARCHITECTURE.md)
- [Database schema](docs/DATA-MODEL.md) · [PostgreSQL + PostGIS DDL](db/postgres/001_init.sql)
- [User journeys, roadmap, operating costs](docs/PLAN.md)
- [Security, privacy & compliance](docs/COMPLIANCE.md)
- [Speed to lead](docs/SPEED-TO-LEAD.md)
- [Deliverability & data quality](docs/DELIVERABILITY.md)
- [Closed-loop revenue](docs/REVENUE.md)
- [Claude connector (MCP): use SkipAlphaBuzi from Claude](docs/CLAUDE-CONNECTOR.md)

## API overview

Authenticated (cookie session): `/api/revenue`, `/api/revenue/flow`, `/api/revenue/model/train`, `/api/revenue/model/apply`, `/api/sla/queue`, `/api/sla/stats`, `/api/leads/:id/respond`, `/api/sla/:id/assign`, `/api/dashboard`, `/api/geo`, `/api/leads`, `/api/leads/:id` (+ `/stage`,
`/outreach`, `/meeting`, `/signals`, `/contacts`, `/tasks`, `/enrich`), `/api/pipeline`, `/api/outreach`
(+ `/approve`, `/reject`, `/sent`, `/response`), `/api/territories`, `/api/icps`, `/api/discover`,
`/api/campaigns`, `/api/agents/:name/run`, `/api/assistant`, `/api/settings/:group`, `/api/import/leads`,
`/api/export/leads.csv`, `/api/privacy/forget`, `/api/audit`.

Public: `/api/public/inbound/:form`, `/api/public/chat`, `/api/public/estimate`, `/embed.js`,
`/l/:industry/:zip`, `/u/:lead/:contact/:token` (unsubscribe).
Webhooks (`x-api-key`): `/webhooks/signals`, `/webhooks/email-reply`, `/webhooks/booking`, `/webhooks/email-events` (also accepts Resend's signed webhooks).
