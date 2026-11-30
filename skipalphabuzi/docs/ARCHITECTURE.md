# SkipAlphaBuzi — System architecture

SkipAlphaBuzi is a modular sales-intelligence service: a Node.js API with a relational
store, a set of single-purpose AI agents on a scheduler, pluggable data providers, and a
no-build web UI plus an embeddable website widget.

## 1. High-level architecture

```mermaid
flowchart LR
  subgraph Sources["Authorized data sources"]
    OSM[OpenStreetMap / Overpass<br/>open data, no key]
    GP[Google Places API]
    WH[Webhooks: n8n · Clay · Apollo · Zapier]
    CSV[CSV import<br/>registries, licensed lists]
    WEB[Your website<br/>widget · landing pages · chatbot]
  end

  subgraph Core["SkipAlphaBuzi service (Node.js)"]
    DISC[Discovery engine<br/>territory → search → dedupe]
    ENR[Enrichment<br/>website audit · profile]
    SIG[Signal store<br/>source · time · confidence]
    SCORE[Explainable scoring<br/>evidence gates]
    PIPE[13-stage pipeline<br/>event-driven]
    OUT[Outreach<br/>draft → compliance → approval]
    LEARN[Learning loop<br/>win rates · A/B]
    ASST[NL assistant<br/>confirm-first]
    AG[Agent orchestrator<br/>+ cron scheduler]
    DB[(SQLite MVP →<br/>PostgreSQL + PostGIS)]
  end

  subgraph Out["Outbound"]
    EMAIL[Email provider<br/>Resend / manual]
    CAL[Calendar booking<br/>webhook]
    UI[Web app · dashboards · map]
  end

  OSM & GP --> DISC
  WH & CSV --> DISC
  WEB --> |consented forms| PIPE
  DISC --> ENR --> SIG --> SCORE --> PIPE
  PIPE --> OUT --> EMAIL
  EMAIL --> |replies webhook| OUT
  CAL --> PIPE
  PIPE & OUT --> LEARN --> SCORE
  AG --> DISC & ENR & SCORE & OUT
  ASST --> DB
  Core --- DB
  DB --> UI
  CLAUDE[[Claude API]] -.-> ENR & OUT & ASST
```

### Request/data flow for one discovered business

1. **Discovery agent** resolves a saved territory (ZIP + radius, ZIP list, polygon, city/county/state)
   to search circles and queries each enabled provider.
2. Each raw record is **normalized and classified** (NAICS → provider tags → keywords) and
   **deduplicated** against existing businesses by external ID, website domain, name + ZIP,
   phone and name + proximity. Matches merge sources and fill gaps; they never overwrite.
3. A **lead** is created with distance from the territory's reference point.
4. **Verification** (multi-source match, reachable website, or provider-verified listing) moves it
   to *Data verified*; **enrichment** runs a one-page website check (robots.txt respected) and turns
   observable deficiencies into *inferred-need* signals; AI writes pain points, recommended services
   and an outreach strategy — each labeled as inference.
5. **Scoring** computes a 0–100 score from ten weighted factors, applies evidence gates and records the
   full explanation and the next best action.
6. **Pipeline** auto-progresses on verified events only (forward-only; manual moves pin a lead).
7. **Outreach agent** drafts personalized messages into the approval queue. Nothing is sent without
   passing compliance checks and (by default) a manager's approval.

## 2. Module map (`src/`)

| Module | Responsibility |
|---|---|
| `config.js` | Environment configuration |
| `db.js` | Schema, data-access helpers, settings with defaults |
| `geo.js` | Haversine distance, bounding boxes, point-in-polygon, ZIP resolution, grid clustering |
| `industries.js` | 14-industry taxonomy with subindustries, NAICS, OSM tags and Google types; classifier |
| `providers/*.js` | `demo` (synthetic, labeled), `osm` (Overpass), `googlePlaces` (Places API New) |
| `discovery.js` | Territory resolution, ingest, dedupe/merge, contacts, lead creation, verify→enrich→score |
| `enrich.js` | Website audit, technology→need signals, digital maturity, prospect profile with provenance |
| `signals.js` | Signal taxonomy (verified intent / engagement / trigger / inferred need) |
| `scoring.js` | Explainable scoring, evidence gates, next best action |
| `pipeline.js` | 13 stages, event→stage rules, manual moves, stalled detection, forecast |
| `outreach.js` | Drafting, compliance gate, approval, sending, reply classification, unsubscribe, sequences |
| `agents.js` | Ten agents + run logging; meeting booking |
| `learning.js` | Smoothed win rates (industry/ZIP/source), A/B significance, insights |
| `analytics.js` | Executive dashboard metrics, geo intelligence |
| `assistant.js` | Natural-language assistant: tools, rules parser, confirm-first actions |
| `inbound.js` | Website forms, assessment scoring, pricing estimate, chatbot qualifier, landing content |
| `security.js` | AES-256-GCM field encryption, keyed email hashes, scrypt, signed sessions, rate limiting |
| `scheduler.js` | Cron jobs and retention purge |
| `app.js` | HTTP API, RBAC, audit logging, public endpoints, webhooks |

## 3. AI agent responsibilities

| Agent | Trigger | Reads | Writes | Guardrails |
|---|---|---|---|---|
| Lead discovery | Daily cron, manual, assistant | Territories, providers | Businesses, leads, signals | Stops at the *quality* target, not raw volume; logs provider costs |
| Geographic research | Daily | Leads + coordinates | Cluster analysis | Read-only |
| Industry classification | After discovery | Low-confidence records | Industry/NAICS | Only replaces with higher-confidence evidence |
| Prospect enrichment | Daily, on demand | Stale / cache-expired records | Profile, tech, inferred needs | robots.txt, one page per site, provenance labels |
| Buying-intent analysis | Daily | All signals | Scores, notifications | Time decay; evidence gates |
| Lead qualification | After discovery | Scores | Stage → Qualified | Requires verified data + threshold |
| Personalized outreach | After qualification, on demand | Profile, signals, campaign | Drafts (pending approval) | Cannot send; facts-only prompt; compliance check |
| Follow-up management | Every 30 min | Sent outreach, stage ages | Follow-up drafts, stalled alerts | Stops on any reply, decline or opt-out |
| Appointment scheduling | Daily, booking webhook | Engaged leads, bookings | Tasks, meeting signals | Bookings come only from the prospect or a user |
| Conversion optimization | Daily | Closed deals, replies | Insights, A/B verdicts | Requires minimum sample sizes before claiming a winner |

All agent runs are recorded in `agent_runs` (items, duration, errors) and surfaced in
*AI agents* and on the dashboard.

## 4. Integrations

| Integration | Status in MVP | Purpose | Notes |
|---|---|---|---|
| **Claude (Anthropic API)** | Built in (`ANTHROPIC_API_KEY`) | Profiles, outreach drafts, reply classification, assistant tool-use, chatbot | Rules fallback keeps every feature working without a key |
| **OpenStreetMap / Overpass** | Built in, no key | Real business discovery (open data, ODbL) | Attribution shown; one query per run; coverage varies by area |
| **Google Places API (New)** | Built in (`GOOGLE_PLACES_API_KEY`) | Discovery with types, phone, website, operating status | ToS: place IDs may be stored; other content refreshed within 30 days (`cache_expires_at`) |
| **Resend** | Built in (`RESEND_API_KEY`) | Sending approved email with `List-Unsubscribe` one-click headers | Default is manual send mode |
| **Webhooks** (`INGEST_API_KEY`) | Built in | `/webhooks/signals`, `/webhooks/email-reply`, `/webhooks/booking` | Connect n8n, Clay, Zapier, Apollo, Calendly/Cal.com |
| **CSV import/export** | Built in | Apollo/Clay exports, state registry downloads, CRM sync | Formula-injection-safe export |
| **Apollo** | Via webhook/CSV | Firmographics, verified business contacts | Respect Apollo's terms; store source on each contact |
| **Clay** | Via webhook | Waterfall enrichment, funding/hiring signals | Push signals with `source` + `sourceUrl` |
| **HubSpot** | Roadmap (Phase 3) | Two-way CRM sync of companies/deals | Use private app token; map stages 1:1 |
| **n8n** | Via webhook | Custom workflows (registry feeds, job boards, news) | Recommended orchestration layer for new sources |
| **Supabase / PostgreSQL + PostGIS** | Schema provided (`db/postgres/001_init.sql`) | Production database with geospatial index | Swap `db.js` helpers; queries are standard SQL |
| **Calendar** (Cal.com, Calendly, Google) | Via `/webhooks/booking` | Appointment bookings → stage + signal | |
| **Census ACS** | Roadmap | Population density per ZIP | UI states "not loaded" until provided — never estimated |

## 5. What runs natively in B12 vs. what needs this backend

B12 is a website builder with built-in forms, scheduling and email marketing; it does not run custom
server code, databases or background jobs.

| Capability | Native in B12 | Needs SkipAlphaBuzi backend / third party |
|---|---|---|
| Industry & ZIP landing pages | ✅ Build pages in B12 (or use `/l/:industry/:zip` here) | — |
| Consultation / contact forms | ✅ B12 forms (data stays in B12) | ✅ Embed `embed.js` forms to route into scoring + pipeline |
| Appointment scheduling | ✅ B12 scheduling | ✅ Booking webhook to update pipeline |
| Newsletter | ✅ B12 email marketing | Optional: embed newsletter form to capture engagement signals |
| AI chatbot qualifier | ❌ | ✅ `embed.js` chat widget (custom-code block) |
| Interactive assessment & pricing calculator | ❌ (static forms only) | ✅ `embed.js` |
| Lead discovery, enrichment, signal detection | ❌ | ✅ This service + data providers |
| Scoring, pipeline, outreach approval, sequences | ❌ | ✅ This service |
| Geospatial search, heatmaps, territories | ❌ | ✅ This service (PostGIS in production) |
| Dashboards, assistant, learning loop | ❌ | ✅ This service |

**Embedding in B12:** add a *Custom code / HTML* section and paste the snippet from
*Settings › Website embed*. The widget posts to this server's public, rate-limited endpoints and
only sends what the visitor types, with an explicit consent checkbox.

## 6. Technical foundations

- **Persistence:** relational schema (14 tables) with indexes on geo, ZIP, domain and stage.
  MVP uses SQLite through Node's built-in `node:sqlite`; production uses PostgreSQL + PostGIS
  (`geography(Point)` + GiST index, `ST_DWithin` for radius search).
- **Geospatial:** bounding-box prefilter + exact haversine in the MVP; PostGIS in production.
- **Background jobs:** `node-cron` schedules (configurable in Settings); every run logged.
- **Auth & RBAC:** scrypt password hashes, HMAC-signed `HttpOnly; SameSite=Strict` session cookies,
  roles viewer < rep < manager < admin enforced per route.
- **Audit:** every successful mutation and login (including failures) is written to `audit_log`
  with request bodies redacted of emails, phones and passwords.
- **Encryption:** contact emails/phones encrypted with AES-256-GCM (`DATA_ENCRYPTION_KEY`);
  suppression uses keyed HMAC hashes so opt-outs persist without storing addresses.
- **Rate limiting:** per-user API limits, stricter limits for AI endpoints, login and public forms.
- **Error handling:** consistent JSON errors; AI failures fall back to deterministic rules;
  provider failures are reported per run without aborting other providers.
- **Monitoring:** `/healthz`, agent run table (status, duration, errors), structured console logs
  (pipe to your platform's log drain).
