// Relational store for the MVP: SQLite via Node's built-in node:sqlite (no native deps).
// The production schema for PostgreSQL + PostGIS lives in db/postgres/001_init.sql and
// mirrors these tables one-to-one; the data-access helpers below are the only place SQL
// dialect matters.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, role TEXT NOT NULL DEFAULT 'rep',
  pw_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Server-only secrets generated on first start (never returned by any API).
-- Personal access tokens for the Claude (MCP) connector. Only a hash is stored.
CREATE TABLE IF NOT EXISTS api_tokens (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), last_used_at TEXT, revoked_at TEXT
);
-- Rate-limit hits kept in the database so limits survive restarts and are shared by every process on it.
CREATE TABLE IF NOT EXISTS rate_hits (bucket TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_rate_hits ON rate_hits(bucket, at);
CREATE TABLE IF NOT EXISTS secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS icps (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, product TEXT, description TEXT,
  industries TEXT NOT NULL DEFAULT '[]', min_employees INTEGER, max_employees INTEGER,
  min_years REAL, max_years REAL, needs TEXT NOT NULL DEFAULT '[]', max_distance_mi REAL,
  deal_value REAL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS territories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL,
  zips TEXT NOT NULL DEFAULT '[]', center_lat REAL, center_lng REAL, radius_mi REAL,
  polygon TEXT, city TEXT, county TEXT, state TEXT,
  industries TEXT NOT NULL DEFAULT '[]', icp_id INTEGER REFERENCES icps(id),
  auto_discover INTEGER NOT NULL DEFAULT 1, daily_target INTEGER NOT NULL DEFAULT 25,
  last_run_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, norm_name TEXT NOT NULL, description TEXT,
  industry TEXT, subindustry TEXT, naics TEXT,
  address TEXT, city TEXT, county TEXT, state TEXT, zip TEXT, lat REAL, lng REAL,
  phone TEXT, website TEXT, domain TEXT, public_email TEXT,
  employees_est INTEGER, revenue_est REAL, founded_year INTEGER, locations INTEGER,
  digital_maturity TEXT, tech TEXT NOT NULL DEFAULT '{}',
  profile TEXT NOT NULL DEFAULT '{}', sources TEXT NOT NULL DEFAULT '[]', source_primary TEXT,
  external_ids TEXT NOT NULL DEFAULT '{}', verification TEXT NOT NULL DEFAULT 'unverified',
  is_demo INTEGER NOT NULL DEFAULT 0, cache_expires_at TEXT,
  last_enriched_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_biz_geo ON businesses(lat, lng);
CREATE INDEX IF NOT EXISTS ix_biz_zip ON businesses(zip);
CREATE INDEX IF NOT EXISTS ix_biz_domain ON businesses(domain);
CREATE INDEX IF NOT EXISTS ix_biz_norm ON businesses(norm_name, zip);
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY, business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT, title TEXT, email_enc TEXT, email_hash TEXT, phone_enc TEXT,
  source TEXT, basis TEXT NOT NULL DEFAULT 'verified', is_role_account INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_contacts_hash ON contacts(email_hash);
CREATE TABLE IF NOT EXISTS signals (
  id INTEGER PRIMARY KEY, business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, detail TEXT,
  source TEXT NOT NULL, source_url TEXT, observed_at TEXT NOT NULL, confidence REAL NOT NULL,
  verification TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(business_id, type, title)
);
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY, business_id INTEGER UNIQUE NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  icp_id INTEGER REFERENCES icps(id), territory_id INTEGER REFERENCES territories(id),
  score INTEGER NOT NULL DEFAULT 0, class TEXT NOT NULL DEFAULT 'low', score_breakdown TEXT NOT NULL DEFAULT '{}',
  stage TEXT NOT NULL DEFAULT 'new', stage_locked INTEGER NOT NULL DEFAULT 0, stage_changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  owner_id INTEGER REFERENCES users(id), value REAL NOT NULL DEFAULT 0,
  distance_mi REAL, ref_label TEXT, next_action TEXT, next_action_due TEXT,
  last_activity_at TEXT, lost_reason TEXT, suppressed INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0, source TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), closed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_leads_stage ON leads(stage);
CREATE INDEX IF NOT EXISTS ix_leads_score ON leads(score);
CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  type TEXT NOT NULL, detail TEXT, actor TEXT, is_demo INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_act_lead ON activities(lead_id, at);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE, owner_id INTEGER,
  title TEXT NOT NULL, due_at TEXT, done_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, icp_id INTEGER REFERENCES icps(id), offer TEXT,
  steps TEXT NOT NULL DEFAULT '[]', variants TEXT NOT NULL DEFAULT '[]', budget REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS outreach (
  id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  contact_id INTEGER REFERENCES contacts(id), campaign_id INTEGER REFERENCES campaigns(id),
  step INTEGER NOT NULL DEFAULT 1, variant TEXT, channel TEXT NOT NULL DEFAULT 'email',
  subject TEXT, body TEXT, personalization TEXT NOT NULL DEFAULT '[]', generator TEXT,
  status TEXT NOT NULL DEFAULT 'pending_approval', compliance TEXT NOT NULL DEFAULT '{}',
  approved_by INTEGER, approved_at TEXT, sent_at TEXT, provider_ref TEXT,
  response TEXT, response_text TEXT, response_at TEXT, is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_out_status ON outreach(status);
CREATE TABLE IF NOT EXISTS suppression (
  email_hash TEXT PRIMARY KEY, reason TEXT NOT NULL, source TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS costs (
  id INTEGER PRIMARY KEY, category TEXT NOT NULL, amount REAL NOT NULL, note TEXT,
  campaign_id INTEGER, is_demo INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS agent_runs (
  id INTEGER PRIMARY KEY, agent TEXT NOT NULL, trigger TEXT, input TEXT, summary TEXT,
  items INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, error TEXT, is_demo INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), ms INTEGER
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT, lead_id INTEGER,
  read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id TEXT,
  detail TEXT, ip TEXT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS inbound_submissions (
  id INTEGER PRIMARY KEY, form TEXT NOT NULL, payload TEXT NOT NULL, consent INTEGER NOT NULL DEFAULT 0,
  referrer TEXT, utm TEXT, lead_id INTEGER, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS response_slas (
  id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  signal_id INTEGER, signal_type TEXT NOT NULL, signal_title TEXT, owner_id INTEGER REFERENCES users(id),
  target_minutes REAL NOT NULL, started_at TEXT NOT NULL, due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', first_response_at TEXT, response_ms INTEGER, response_channel TEXT, responder TEXT,
  breached_at TEXT, escalated_at TEXT, cancel_reason TEXT, is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_sla_status ON response_slas(status, due_at);
CREATE INDEX IF NOT EXISTS ix_sla_lead ON response_slas(lead_id);
CREATE TABLE IF NOT EXISTS stage_history (
  id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_stage TEXT, to_stage TEXT NOT NULL, actor TEXT, auto INTEGER NOT NULL DEFAULT 0, is_demo INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_hist_lead ON stage_history(lead_id, at);
CREATE TABLE IF NOT EXISTS score_snapshots (
  id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  event TEXT NOT NULL, score INTEGER NOT NULL, class TEXT NOT NULL, factors TEXT NOT NULL DEFAULT '{}', is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_snap_lead ON score_snapshots(lead_id);
CREATE TABLE IF NOT EXISTS pending_actions (
  id TEXT PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, params TEXT NOT NULL, summary TEXT,
  status TEXT NOT NULL DEFAULT 'pending', expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

let db;
export function openDb(file = path.join(config.dataDir, 'skipalphabuzi.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Additive migrations for databases created by earlier versions.
  for (const sql of [
    'ALTER TABLE notifications ADD COLUMN user_id INTEGER',
    "ALTER TABLE contacts ADD COLUMN verify_status TEXT NOT NULL DEFAULT 'unverified'", 'ALTER TABLE contacts ADD COLUMN verify_reason TEXT',
    'ALTER TABLE contacts ADD COLUMN verified_at TEXT', 'ALTER TABLE contacts ADD COLUMN soft_bounces INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE outreach ADD COLUMN delivery_status TEXT', 'ALTER TABLE outreach ADD COLUMN delivered_at TEXT', 'ALTER TABLE outreach ADD COLUMN bounce_type TEXT',
    'ALTER TABLE outreach ADD COLUMN bounced_at TEXT', 'ALTER TABLE outreach ADD COLUMN complained_at TEXT',
    "ALTER TABLE businesses ADD COLUMN status TEXT NOT NULL DEFAULT 'active'", 'ALTER TABLE businesses ADD COLUMN status_reason TEXT', 'ALTER TABLE businesses ADD COLUMN quality_score INTEGER',
    'CREATE INDEX IF NOT EXISTS ix_out_provider ON outreach(provider_ref)',
    'ALTER TABLE leads ADD COLUMN lost_reason_code TEXT', 'ALTER TABLE costs ADD COLUMN source TEXT',
    'ALTER TABLE inbound_submissions ADD COLUMN email_hash TEXT', 'ALTER TABLE users ADD COLUMN disabled_at TEXT',
    'ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE suppression ADD COLUMN stable_hash TEXT', 'CREATE INDEX IF NOT EXISTS ix_supp_stable ON suppression(stable_hash)'
  ]) { try { db.exec(sql); } catch { /* already applied */ } }
  return db;
}
export const getDb = () => db || openDb();

// --- tiny helpers ---
export const all = (sql, ...p) => getDb().prepare(sql).all(...p);
export const one = (sql, ...p) => getDb().prepare(sql).get(...p);
export const run = (sql, ...p) => getDb().prepare(sql).run(...p);
export function tx(fn) {
  const d = getDb();
  d.exec('BEGIN');
  try { const r = fn(); d.exec('COMMIT'); return r; } catch (e) { d.exec('ROLLBACK'); throw e; }
}
export const J = (s, d = null) => { try { return s == null ? d : JSON.parse(s); } catch { return d; } };
export const now = () => new Date().toISOString();

/** Insert a row from an object; JSON-encodes objects/arrays. Returns the new id. */
export function insert(table, obj) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  const vals = keys.map((k) => enc(obj[k]));
  const r = run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...vals);
  return Number(r.lastInsertRowid);
}
export function update(table, id, obj, idCol = 'id') {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE ${idCol} = ?`, ...keys.map((k) => enc(obj[k])), id);
}
function enc(v) {
  if (v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

// --- settings (JSON values with defaults) ---
export const DEFAULT_SETTINGS = {
  company: { name: 'Your Company', senderName: 'Your Name', senderEmail: '', physicalAddress: '', website: '', offer: 'AI automation, websites and digital operations for local businesses' },
  automation: {
    dailyDiscoveryTarget: 50, weeklyDiscoveryTarget: 250, minQualityScore: 30, refreshDays: 30,
    discoveryCron: '7 6 * * *', sequenceCron: '*/30 * * * *', stalledCron: '13 8 * * *',
    providers: ['demo', 'osm', 'google_places'],
    // Estimated USD per Google Places search request, used for cost tracking. Set it from your Google Cloud billing.
    googleCostPerRequest: 0.035
  },
  outreach: {
    requireApproval: true, approverRoles: ['admin', 'manager'], maxTouchesPer30Days: 3, minDaysBetweenTouches: 4,
    followUpIntervalsDays: [4, 7, 14], dailySendCap: 40, provider: 'manual'
  },
  scoring: {
    weights: { icpFit: 20, proximity: 10, industry: 10, needs: 10, intent: 20, engagement: 10, urgency: 5, contactability: 5, reliability: 5, historical: 5 },
    thresholds: { hot: 80, warm: 60, cold: 30 }, qualifiedMin: 50
  },
  pipeline: { stalledDays: { default: 10, proposal: 7, negotiation: 7, meeting: 3 } },
  notifications: { hotLead: true, engagement: true, stalled: true, dailyDigest: true },
  retention: { nonCustomerContactDays: 365, suppressionForever: true, inboundRawDays: 180 },
  learning: { minSampleForAB: 30 },
  revenue: {
    // Calibration needs enough closed deals to mean anything; the learned model needs more.
    minClosedForCalibration: 20, minBandSample: 5, minClosedForModel: 200, lastModel: null, lastAlertAt: null
  },
  deliverability: {
    verifyBeforeApproval: true, reverifyDays: 90,
    // Automatic pause (circuit breaker) over real sends in a rolling window
    autoPause: true, windowDays: 14, minSample: 20, maxBounceRate: 2, maxComplaintRate: 0.1, softBounceLimit: 3,
    pausedAt: null, pauseReason: null,
    // Gradual ramp for a new sending domain: startCap/day, growing dailyIncreasePct% per day up to the daily cap
    warmup: { enabled: false, startDate: null, startCap: 10, dailyIncreasePct: 15 },
    dkimSelectors: ['resend', 'google', 'selector1', 'selector2', 'default', 'k1', 's1', 'mail'],
    lastDomainCheck: null
  },
  sla: {
    enabled: true,
    // Minutes to first human response, per signal type. Remove a type to stop timing it.
    targets: { consultation_request: 5, appointment_booked: 15, inbound_form: 15, assessment_completed: 60, email_reply_positive: 60, email_reply_neutral: 240, recommendation_request: 240, procurement: 240, resource_download: 1440 },
    businessHours: { enabled: false, start: 8, end: 18, days: [1, 2, 3, 4, 5] },
    assignRoles: ['rep'],
    autoAck: {
      enabled: false, approvedBy: null, approvedByEmail: null, approvedAt: null,
      subject: 'We got your request, {first_name}',
      body: 'Hi {first_name},\n\nThanks for reaching out to {company} — we received your request for {business} and a real person will contact you shortly.\n\n{sender}'
    }
  }
};
export function getSettings() {
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const r of all('SELECT key, value FROM settings')) out[r.key] = { ...(out[r.key] || {}), ...J(r.value, {}) };
  return out;
}
export function saveSetting(key, value) {
  if (!(key in DEFAULT_SETTINGS)) throw new Error(`Unknown setting group: ${key}`);
  run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}
