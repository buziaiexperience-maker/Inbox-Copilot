import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS series (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY, topic TEXT NOT NULL, category TEXT NOT NULL, angle TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,                -- trend | evergreen | question | misconception
  scores TEXT NOT NULL,              -- JSON per-criterion scores
  total REAL NOT NULL, evidence TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS episodes (
  id TEXT PRIMARY KEY,                -- video id, e.g. BUZI-20261210-001
  series_id TEXT REFERENCES series(id), episode_number INTEGER,
  opportunity_id TEXT REFERENCES opportunities(id),
  topic TEXT NOT NULL, category TEXT NOT NULL, audience TEXT NOT NULL,
  learning_objective TEXT NOT NULL DEFAULT '', humor_mechanism TEXT NOT NULL DEFAULT '',
  publish_date TEXT,                  -- YYYY-MM-DD in the channel timezone
  previous_episode_id TEXT, next_teaser TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL, state_reason TEXT NOT NULL DEFAULT '',
  regenerations INTEGER NOT NULL DEFAULT 0, evergreen INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS episodes_state ON episodes(state);
CREATE INDEX IF NOT EXISTS episodes_date ON episodes(publish_date);

-- One row per stage output (script, factcheck, storyboard, ...). Latest version wins.
CREATE TABLE IF NOT EXISTS artifacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, episode_id TEXT NOT NULL REFERENCES episodes(id),
  kind TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(episode_id, kind, version)
);

CREATE TABLE IF NOT EXISTS transitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, episode_id TEXT NOT NULL, from_state TEXT, to_state TEXT NOT NULL,
  actor TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, idempotency_key TEXT UNIQUE NOT NULL,
  kind TEXT NOT NULL, episode_id TEXT, status TEXT NOT NULL,       -- queued|running|done|failed|dead
  attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after TEXT NOT NULL, last_error TEXT NOT NULL DEFAULT '', result TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status, run_after);

CREATE TABLE IF NOT EXISTS locks (name TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, day TEXT NOT NULL, month TEXT NOT NULL,
  episode_id TEXT, agent TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL DEFAULT '',
  operation TEXT NOT NULL, units TEXT NOT NULL DEFAULT '{}', usd REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS costs_day ON costs(day);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL, provider TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '', license TEXT NOT NULL, usage_restrictions TEXT NOT NULL DEFAULT '',
  commercial_ok INTEGER NOT NULL, cost_usd REAL NOT NULL DEFAULT 0, sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS asset_usage (asset_id TEXT NOT NULL REFERENCES assets(id), episode_id TEXT NOT NULL, PRIMARY KEY (asset_id, episode_id));

CREATE TABLE IF NOT EXISTS publications (
  episode_id TEXT NOT NULL, platform TEXT NOT NULL, idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL,              -- pending|uploading|processing|scheduled|published|verified|failed|package_ready
  remote_id TEXT, remote_url TEXT, container_id TEXT, scheduled_for TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL, PRIMARY KEY (episode_id, platform)
);

CREATE TABLE IF NOT EXISTS metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT, episode_id TEXT NOT NULL, platform TEXT NOT NULL,
  collected_at TEXT NOT NULL, data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credentials (name TEXT PRIMARY KEY, ciphertext TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, agent TEXT NOT NULL, episode_id TEXT,
  model TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, duration_ms INTEGER NOT NULL DEFAULT 0,
  usd REAL NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT ''
);
`;

export const now = () => new Date().toISOString();

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return wrap(db);
}

function wrap(db) {
  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) { s = db.prepare(sql); cache.set(sql, s); }
    return s;
  };
  return {
    raw: db,
    run: (sql, ...p) => stmt(sql).run(...p),
    get: (sql, ...p) => stmt(sql).get(...p),
    all: (sql, ...p) => stmt(sql).all(...p),
    exec: (sql) => db.exec(sql),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    getSetting(key, fallback = null) {
      const r = stmt('SELECT value FROM settings WHERE key = ?').get(key);
      return r ? JSON.parse(r.value) : fallback;
    },
    setSetting(key, value) {
      stmt('INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
        .run(key, JSON.stringify(value), now());
    },
    close: () => db.close()
  };
}
