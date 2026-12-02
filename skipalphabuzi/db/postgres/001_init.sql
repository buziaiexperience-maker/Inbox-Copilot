-- SkipAlphaBuzi production schema: PostgreSQL 15+ with PostGIS (works on Supabase).
-- Mirrors src/db.js one-to-one, with native types and geospatial indexes.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TYPE user_role AS ENUM ('viewer', 'rep', 'manager', 'admin');
CREATE TYPE signal_category AS ENUM ('verified_intent', 'engagement', 'trigger_event', 'inferred_need');
CREATE TYPE lead_class AS ENUM ('hot', 'warm', 'cold', 'low');
CREATE TYPE pipeline_stage AS ENUM ('new','verified','enriched','qualified','outreach','warm','engaged','meeting','proposal','negotiation','won','lost','nurture');

CREATE TABLE users (
  id bigserial PRIMARY KEY, email citext UNIQUE NOT NULL, name text, role user_role NOT NULL DEFAULT 'rep',
  pw_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);

CREATE TABLE icps (
  id bigserial PRIMARY KEY, name text NOT NULL, product text, description text,
  industries text[] NOT NULL DEFAULT '{}', min_employees int, max_employees int, min_years numeric, max_years numeric,
  needs text[] NOT NULL DEFAULT '{}', max_distance_mi numeric, deal_value numeric DEFAULT 0, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE territories (
  id bigserial PRIMARY KEY, name text NOT NULL,
  type text NOT NULL CHECK (type IN ('radius','zip_list','polygon','city','county','state')),
  zips text[] NOT NULL DEFAULT '{}', center geography(Point, 4326), radius_mi numeric CHECK (radius_mi IN (5,10,15,25,50,100)),
  area geography(Polygon, 4326), city text, county text, state text, industries text[] NOT NULL DEFAULT '{}',
  icp_id bigint REFERENCES icps(id), auto_discover boolean NOT NULL DEFAULT true, daily_target int NOT NULL DEFAULT 25,
  last_run_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE businesses (
  id bigserial PRIMARY KEY, name text NOT NULL, norm_name text NOT NULL, description text,
  industry text, subindustry text, naics text,
  address text, city text, county text, state text, zip text, geom geography(Point, 4326),
  phone text, website text, domain text, public_email text,
  employees_est int, revenue_est numeric, founded_year int, locations int,
  digital_maturity text, tech jsonb NOT NULL DEFAULT '{}', profile jsonb NOT NULL DEFAULT '{}',
  sources text[] NOT NULL DEFAULT '{}', source_primary text, external_ids jsonb NOT NULL DEFAULT '{}',
  verification text NOT NULL DEFAULT 'unverified', is_demo boolean NOT NULL DEFAULT false, cache_expires_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed')), status_reason text, quality_score int,
  last_enriched_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_biz_geom ON businesses USING gist (geom);
CREATE INDEX ix_biz_zip ON businesses (zip);
CREATE INDEX ix_biz_domain ON businesses (domain);
CREATE INDEX ix_biz_norm ON businesses (norm_name, zip);
CREATE INDEX ix_biz_name_trgm ON businesses USING gin (norm_name gin_trgm_ops);
CREATE INDEX ix_biz_ext ON businesses USING gin (external_ids jsonb_path_ops);
CREATE INDEX ix_biz_industry ON businesses (industry, subindustry);

CREATE TABLE contacts (
  id bigserial PRIMARY KEY, business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text, title text, email_enc text, email_hash text, phone_enc text, source text NOT NULL,
  verify_status text NOT NULL DEFAULT 'unverified' CHECK (verify_status IN ('unverified','valid','risky','invalid','unknown')), verify_reason text, verified_at timestamptz, soft_bounces int NOT NULL DEFAULT 0,
  basis text NOT NULL DEFAULT 'verified', is_role_account boolean NOT NULL DEFAULT false, is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_contacts_hash ON contacts (email_hash);

CREATE TABLE signals (
  id bigserial PRIMARY KEY, business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type text NOT NULL, category signal_category NOT NULL, title text NOT NULL, detail text,
  source text NOT NULL, source_url text, observed_at timestamptz NOT NULL,
  confidence numeric NOT NULL CHECK (confidence BETWEEN 0 AND 1), verification text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, type, title)
);
CREATE INDEX ix_signals_cat ON signals (category, observed_at DESC);

CREATE TABLE leads (
  id bigserial PRIMARY KEY, business_id bigint UNIQUE NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  icp_id bigint REFERENCES icps(id), territory_id bigint REFERENCES territories(id),
  score int NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100), class lead_class NOT NULL DEFAULT 'low', score_breakdown jsonb NOT NULL DEFAULT '{}',
  stage pipeline_stage NOT NULL DEFAULT 'new', stage_locked boolean NOT NULL DEFAULT false, stage_changed_at timestamptz NOT NULL DEFAULT now(),
  owner_id bigint REFERENCES users(id), value numeric NOT NULL DEFAULT 0, distance_mi numeric, ref_label text,
  next_action text, next_action_due timestamptz, last_activity_at timestamptz, lost_reason text,
  lost_reason_code text CHECK (lost_reason_code IN ('price','timing','competitor','no_response','bad_fit','in_house','no_decision','other')),
  suppressed boolean NOT NULL DEFAULT false, is_demo boolean NOT NULL DEFAULT false, source text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz,
  CHECK (stage <> 'lost' OR lost_reason IS NOT NULL)
);
CREATE INDEX ix_leads_stage ON leads (stage);
CREATE INDEX ix_leads_score ON leads (score DESC);

CREATE TABLE activities (
  id bigserial PRIMARY KEY, lead_id bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  type text NOT NULL, detail text, actor text, is_demo boolean NOT NULL DEFAULT false, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_act_lead ON activities (lead_id, at DESC);

CREATE TABLE tasks (
  id bigserial PRIMARY KEY, lead_id bigint REFERENCES leads(id) ON DELETE CASCADE, owner_id bigint REFERENCES users(id),
  title text NOT NULL, due_at timestamptz, done_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaigns (
  id bigserial PRIMARY KEY, name text NOT NULL, icp_id bigint REFERENCES icps(id), offer text,
  steps jsonb NOT NULL DEFAULT '[]', variants jsonb NOT NULL DEFAULT '[]', budget numeric DEFAULT 0,
  status text NOT NULL DEFAULT 'active', is_demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE outreach (
  id bigserial PRIMARY KEY, lead_id bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  contact_id bigint REFERENCES contacts(id) ON DELETE SET NULL, campaign_id bigint REFERENCES campaigns(id),
  step int NOT NULL DEFAULT 1, variant text, channel text NOT NULL DEFAULT 'email',
  subject text, body text, personalization jsonb NOT NULL DEFAULT '[]', generator text,
  status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval','blocked','approved','sent','rejected','cancelled')),
  compliance jsonb NOT NULL DEFAULT '{}', approved_by bigint REFERENCES users(id), approved_at timestamptz,
  sent_at timestamptz, provider_ref text, response text, response_text text, response_at timestamptz,
  delivery_status text, delivered_at timestamptz, bounce_type text CHECK (bounce_type IN ('hard','soft')), bounced_at timestamptz, complained_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'sent' OR approved_at IS NOT NULL)
);
CREATE INDEX ix_out_status ON outreach (status);
CREATE INDEX ix_out_provider ON outreach (provider_ref);

CREATE TABLE suppression (email_hash text PRIMARY KEY, reason text NOT NULL, source text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE costs (id bigserial PRIMARY KEY, category text NOT NULL, source text, amount numeric NOT NULL, note text, campaign_id bigint REFERENCES campaigns(id), is_demo boolean NOT NULL DEFAULT false, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE agent_runs (id bigserial PRIMARY KEY, agent text NOT NULL, trigger text, input jsonb, summary jsonb, items int NOT NULL DEFAULT 0, status text NOT NULL, error text, is_demo boolean NOT NULL DEFAULT false, started_at timestamptz NOT NULL DEFAULT now(), ms int);
CREATE TABLE notifications (id bigserial PRIMARY KEY, user_id bigint REFERENCES users(id) ON DELETE CASCADE, type text NOT NULL, title text NOT NULL, body text, lead_id bigint REFERENCES leads(id) ON DELETE CASCADE, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
-- Speed-to-lead response deadlines (one open clock per lead).
CREATE TABLE response_slas (
  id bigserial PRIMARY KEY, lead_id bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  signal_id bigint REFERENCES signals(id) ON DELETE SET NULL, signal_type text NOT NULL, signal_title text,
  owner_id bigint REFERENCES users(id), target_minutes numeric NOT NULL, started_at timestamptz NOT NULL, due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','breached','met','missed','expired','cancelled')),
  first_response_at timestamptz, response_ms bigint, response_channel text, responder text,
  breached_at timestamptz, escalated_at timestamptz, cancel_reason text, is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_sla_status ON response_slas (status, due_at);
CREATE UNIQUE INDEX ux_sla_one_open ON response_slas (lead_id) WHERE status IN ('open','breached');
-- Closed-loop revenue: every stage move, and the score frozen at decision points.
CREATE TABLE stage_history (
  id bigserial PRIMARY KEY, lead_id bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_stage pipeline_stage, to_stage pipeline_stage NOT NULL, actor text, auto boolean NOT NULL DEFAULT false,
  is_demo boolean NOT NULL DEFAULT false, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_hist_lead ON stage_history (lead_id, at);
CREATE TABLE score_snapshots (
  id bigserial PRIMARY KEY, lead_id bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  event text NOT NULL, score int NOT NULL, class lead_class NOT NULL, factors jsonb NOT NULL DEFAULT '{}',
  is_demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lead_id, event)
);
CREATE TABLE audit_log (id bigserial PRIMARY KEY, user_id bigint REFERENCES users(id), action text NOT NULL, entity text, entity_id text, detail jsonb, ip inet, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE inbound_submissions (id bigserial PRIMARY KEY, form text NOT NULL, payload jsonb NOT NULL, consent boolean NOT NULL DEFAULT false, referrer text, utm jsonb, lead_id bigint REFERENCES leads(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE pending_actions (id text PRIMARY KEY, user_id bigint REFERENCES users(id), action text NOT NULL, params jsonb NOT NULL, summary text, status text NOT NULL DEFAULT 'pending', expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

-- Optional reference data: ZIP centroids and Census ACS population (load from Census files).
CREATE TABLE zip_centroids (zip text PRIMARY KEY, geom geography(Point, 4326) NOT NULL, city text, county text, state text, population int, land_area_sq_mi numeric, source text NOT NULL);
CREATE INDEX ix_zip_geom ON zip_centroids USING gist (geom);

-- Audit log is append-only for application roles.
REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;
