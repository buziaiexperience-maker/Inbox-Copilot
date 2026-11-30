# Database schema

The MVP schema (`src/db.js`, SQLite) and the production schema
([`db/postgres/001_init.sql`](../db/postgres/001_init.sql), PostgreSQL + PostGIS) have the same
tables and columns. Production adds native types (`jsonb`, `timestamptz`, `geography`) and
geospatial indexes.

```mermaid
erDiagram
  users ||--o{ leads : owns
  icps ||--o{ leads : "best match"
  territories ||--o{ leads : "discovered in"
  businesses ||--|| leads : "1:1 sales record"
  businesses ||--o{ contacts : has
  businesses ||--o{ signals : has
  leads ||--o{ activities : timeline
  leads ||--o{ tasks : has
  leads ||--o{ outreach : receives
  campaigns ||--o{ outreach : groups
  contacts ||--o{ outreach : "sent to"
  leads ||--o{ inbound_submissions : "created by"
```

| Table | Purpose | Key columns |
|---|---|---|
| `businesses` | Firmographic record per real-world business | name, industry/subindustry/NAICS, address, ZIP, lat/lng (→ `geom`), website/domain, employees_est, revenue_est, founded_year, tech (jsonb), **profile (jsonb: each field has value + basis + source + asOf)**, sources[], external_ids{}, verification, is_demo, cache_expires_at |
| `contacts` | Lawfully sourced business contacts | email_enc, phone_enc (AES-GCM), email_hash (HMAC), source, basis, is_role_account |
| `signals` | Buying signals | type, **category** (verified_intent / engagement / trigger_event / inferred_need), title, detail, **source, source_url, observed_at, confidence, verification** |
| `leads` | Sales state per business | score, class, score_breakdown (full explanation), stage, stage_locked, value, distance_mi, ref_label, owner, suppressed, source, closed_at |
| `activities` | Timeline (stage changes, outreach, replies, meetings) | type, detail, actor, at |
| `tasks` | Follow-up tasks | title, due_at, done_at |
| `icps` | Ideal Customer Profiles | industries[], employee/years ranges, needs[], max distance, deal value |
| `territories` | Saved geographies | type (radius, zip_list, polygon, city, county, state), center, radius, zips[], polygon, industries[], daily_target, auto_discover |
| `campaigns` | Sequences and A/B variants | steps[], variants[], offer, budget |
| `outreach` | Every drafted/sent message | step, variant, subject, body, personalization[], generator, status, compliance{}, approved_by/at, sent_at, response, response_at |
| `suppression` | Opt-outs and erasures | email_hash (PK), reason, source |
| `costs` | Spend for CAC and cost-per-qualified-lead | category, amount, campaign_id |
| `agent_runs` | Agent observability | agent, trigger, items, status, error, ms |
| `notifications` | In-app alerts | type, title, lead_id, read |
| `audit_log` | Security audit trail | user_id, action, entity, detail (redacted), ip |
| `inbound_submissions` | Raw website submissions (retention-purged) | form, payload, consent, referrer, utm, lead_id |
| `pending_actions` | Assistant confirmations | action, params, expires_at, status |
| `settings` | Configuration groups (JSON) | company, automation, outreach, scoring, pipeline, notifications, retention, learning |

### Provenance rules

- Every signal **must** have a `source`; the API rejects signals without one.
- Profile fields carry `basis`: `verified` (from a cited source), `estimate` (provider estimate),
  `inference` (our analysis or AI), `unknown` (no reliable source — shown as such, never guessed).
- `is_demo = 1` marks synthetic data on every table that can hold it; dashboards can exclude it.

### Geospatial queries (production)

```sql
-- Businesses within 25 miles of a ZIP centroid, nearest first
SELECT b.*, ST_Distance(b.geom, z.geom) / 1609.34 AS miles
FROM businesses b, zip_centroids z
WHERE z.zip = '27610' AND ST_DWithin(b.geom, z.geom, 25 * 1609.34)
ORDER BY miles;

-- Inside a custom district polygon
SELECT * FROM businesses WHERE ST_Covers(ST_GeogFromText('POLYGON((...))'), geom);
```
