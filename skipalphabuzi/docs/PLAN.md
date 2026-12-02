# User journeys, roadmap and operating costs

## 1. User journeys

### A. Owner / sales lead — first week
1. **Set up** (15 min): Settings › Company (sender, physical address, offer, HQ ZIP), then
   *Territories & ICPs*: create an ICP ("Home-care agencies, 5–150 staff, need online intake") and a
   territory ("27610 + 25 mi", daily target 25).
2. **Discover**: click *Discover now* (or wait for the 6:07 am run). Results show how many listings were
   checked, how many were new, how many were merged as duplicates and how many cleared the quality bar.
3. **Review**: *Prospects* filtered to the territory, sorted by score. Open a card: the score breakdown
   says why it was selected, which signals were seen (with sources and dates) and what to do next.
   Profile fields are labeled *Verified*, *Estimate*, *AI inference* or *Unknown*.
4. **Reach out**: *Draft outreach* → the message appears in *Outreach › Needs approval* with a
   compliance check. Edit, approve, send (or copy and *Mark as sent* in manual mode).
5. **Respond**: replies come in via webhook (or *Log reply*); positive replies move the lead to
   *Engaged*, create a booking task and raise a notification. Declines move to nurture and stop the
   sequence; opt-outs are suppressed permanently.
6. **Close**: drag cards through *Meeting → Proposal → Negotiation → Won/Lost* (lost requires a reason).
   The learning loop updates industry/ZIP/source win rates, which feed the historical factor in scoring.

### B. Sales rep — daily
- Open the dashboard → *Stalled opportunities* and the bell.
- Ask the assistant: *"Identify opportunities that require immediate follow-up"*, then
  *"Recommend the next best action for each opportunity"*.
- Work the approval queue items assigned to them; a manager approves sends.

### C. Website visitor (inbound)
1. Lands on an industry/ZIP page (e.g. `/l/healthcare/27610`, or a B12 page with the embed).
2. Takes the 2-minute assessment → sees a readiness score and gaps; or uses the pricing calculator;
   or chats with the qualifier bot; or books a consultation — always with an explicit consent checkbox.
3. The submission is matched to an existing business (dedupe) or creates one, records a *verified
   intent* or *engagement* signal, is enriched and scored, lands in *Engaged* and notifies the team.

### D. Admin
- Manages users and roles, scoring weights (must total 100), outreach controls, providers and
  schedules; reviews the audit log; processes erasure requests (*Outreach › Suppression*).

## 2. Implementation roadmap

| Phase | Scope | Status |
|---|---|---|
| **0 — Foundations** | Schema, auth/RBAC, audit log, encryption, settings, demo mode | ✅ This MVP |
| **1 — MVP** | Discovery (OSM, Google Places, demo), dedupe, classification, website audit, signals, explainable scoring with evidence gates, 13-stage Kanban, outreach drafts + compliance + approval, unsubscribe/suppression, replies, sequences, A/B, inbound widget/landing pages/chatbot, dashboards, map/heatmap/clusters, assistant, 10 agents, scheduler, CSV import/export, webhooks, tests | ✅ This MVP |
| **1.5 — Speed to lead** | Response deadlines, auto-assignment, escalation, instant acknowledgement, response-time reporting | ✅ Done |
| **1.6 — Deliverability & data quality** | Email verification, bounce/complaint feedback, automatic pause, warm-up, domain health, record quality scores, closed-business detection | ✅ Done |
| **1.7 — Closed-loop revenue** | Score calibration, lost-reason taxonomy, revenue attribution, stage flow, learned scoring weights | ✅ Done |
| **2 — Production hardening** (2–3 weeks) | Move to PostgreSQL + PostGIS (schema ready), job queue (pg-boss/BullMQ) with retries, OpenTelemetry + error tracking, per-tenant rate limits, Resend inbound parse for replies, Google OAuth/SSO, backups | Next |
| **3 — Data depth** (3–4 weeks) | Apollo/Clay connectors for firmographics & verified business contacts; job-board hiring signals (licensed API); state business-registry feeds via n8n; SAM.gov/local procurement feeds; Census ACS population density per ZIP; HubSpot two-way sync | Planned |
| **4 — Optimization** (ongoing) | Logistic-regression scoring trained on closed deals (replaces hand weights once ≥200 outcomes), send-time optimization, multi-armed bandit for variants, territory recommendations | Planned |
| **5 — Scale** | Multi-tenant workspaces, SOC 2 controls, data residency options | Later |

Acceptance criteria met by this MVP are listed in the README and covered by `npm test`.

## 3. Estimated operating costs

Prices are list prices as of late 2026 from public pricing pages and **change often — verify before
budgeting**. Volumes assume ~1,000 new businesses discovered and ~400 outreach drafts per month.

| Item | MVP (single user) | Growth (3–5 users) | Notes |
|---|---|---|---|
| Hosting (app) | $7–25 / mo | $25–85 / mo | Render/Fly/Railway small instance; SQLite needs a persistent disk |
| Database | $0 (SQLite) | $25 / mo | Supabase Pro or managed Postgres with PostGIS |
| Claude API | $5–20 / mo | $30–120 / mo | ~1.5k input + 400 output tokens per profile or draft; rules fallback costs $0 |
| Google Places API | $0–40 / mo | $40–200 / mo | ~$0.03–0.04 per Nearby/Text Search request; one request returns up to 20 places; monthly free usage tiers may apply |
| OpenStreetMap / Overpass | $0 | $0 (or self-host ~$20 / mo) | Public instance has fair-use limits |
| Email sending (Resend) | $0 (3k/mo free) | $20 / mo | Use a separate sending domain with SPF/DKIM/DMARC |
| Apollo (optional) | — | $49–119 / user / mo | Business contacts & firmographics |
| Clay (optional) | — | from ~$149 / mo | Waterfall enrichment, signals |
| n8n (optional) | $0 self-hosted | ~$24 / mo cloud | Orchestrating extra sources |
| **Total** | **~$15–90 / mo** | **~$200–700 / mo** | Excludes optional paid data subscriptions in MVP column |

The dashboard computes **cost per qualified lead** and **CAC** from the `costs` table; Google Places
calls are logged there automatically. Log other spend (data plans, ad budgets) to keep those metrics honest.
