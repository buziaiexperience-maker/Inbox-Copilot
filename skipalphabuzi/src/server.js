import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { openDb, one, run } from './db.js';
import { createApp } from './app.js';
import { syncAdminFromEnv, ensureDefaults, seedDemo } from './seed.js';
import { startScheduler } from './scheduler.js';
import { backfillStageHistory } from './revenue.js';

// Demo mode: start from the snapshot built at image-build time (see src/build-demo.js) when present.
const DB_FILE = path.join(config.dataDir, 'skipalphabuzi.db');
const TEMPLATE = process.env.DEMO_TEMPLATE_DIR || path.join(ROOT, 'demo-template');
let fromSnapshot = false;
if (config.demo && !fs.existsSync(DB_FILE) && fs.existsSync(path.join(TEMPLATE, 'skipalphabuzi.db'))) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  for (const f of ['skipalphabuzi.db', '.data-key']) if (fs.existsSync(path.join(TEMPLATE, f))) fs.copyFileSync(path.join(TEMPLATE, f), path.join(config.dataDir, f));
  fromSnapshot = true;
}

openDb();
if (fromSnapshot) shiftDemoDates();
backfillStageHistory();
let created;
try { created = syncAdminFromEnv(); }
catch (e) { console.error(`\nCannot start: ${e.message}\nFix it in your host's environment settings, then redeploy.\n`); process.exit(1); }
ensureDefaults();
const app = createApp();

// Open the port right away (hosts like Render wait for it), and serve a short
// "starting up" page until demo seeding has finished.
let ready = !config.demo || fromSnapshot;
const LOADING = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="5"><title>Starting SkipAlphaBuzi</title>
<style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;padding:16px;background:#f9f9f9;color:#191919;text-align:center}</style></head>
<body><div><h1>Starting up…</h1><p>Preparing the demo workspace. This page refreshes automatically.</p></div></body></html>`;
const server = http.createServer((req, res) => {
  if (ready || req.url === '/healthz') return app(req, res);
  res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '5' });
  res.end(LOADING);
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') { console.error(`Port ${config.port} is already in use — is another copy running?`); process.exit(1); }
  throw err;
});
await new Promise((resolve) => server.listen(config.port, '0.0.0.0', resolve));
{ // startup log
  console.log(`SkipAlphaBuzi listening on port ${config.port}${config.demo ? ' (DEMO — sign in as admin@skipalphabuzi.local / demo)' : ''}`);
  if (created) console.log(`Admin account: ${created}`);
}

if (config.demo && !fromSnapshot) {
  console.log('DEMO mode: seeding synthetic, clearly labeled demo data (first run only)…');
  const t0 = Date.now();
  try {
    if (await seedDemo()) console.log(`Demo data ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    console.error('Demo seeding failed:', e.message);
  }
  ready = true;
}
startScheduler();

/** Move every timestamp in the snapshot forward so "today", ages and trends match the current date. */
function shiftDemoDates() {
  const meta = one(`SELECT value FROM settings WHERE key = 'meta'`);
  const seededAt = meta ? JSON.parse(meta.value).seededAt : null;
  if (!seededAt) return;
  const secs = Math.floor((Date.now() - new Date(seededAt).getTime()) / 1000);
  if (secs <= 0) return;
  const COLS = {
    businesses: ['created_at', 'updated_at', 'last_enriched_at', 'cache_expires_at'], contacts: ['created_at', 'verified_at'], signals: ['observed_at', 'created_at'],
    leads: ['created_at', 'updated_at', 'stage_changed_at', 'closed_at', 'last_activity_at', 'next_action_due'], activities: ['at'],
    tasks: ['due_at', 'done_at', 'created_at'], outreach: ['created_at', 'approved_at', 'sent_at', 'response_at', 'delivered_at', 'bounced_at', 'complained_at'], costs: ['at'],
    agent_runs: ['started_at'], notifications: ['created_at'], inbound_submissions: ['created_at'], territories: ['created_at', 'last_run_at'],
    campaigns: ['created_at'], icps: ['created_at'], users: ['created_at'], audit_log: ['at'],
    stage_history: ['at'], score_snapshots: ['created_at'],
    response_slas: ['started_at', 'due_at', 'first_response_at', 'breached_at', 'escalated_at', 'created_at']
  };
  for (const [table, cols] of Object.entries(COLS).filter(([, c]) => c.length))
    run(`UPDATE ${table} SET ${cols.map((c) => `${c} = CASE WHEN ${c} IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', ${c}, '+${secs} seconds') END`).join(', ')}`);
  run(`UPDATE settings SET value = ? WHERE key = 'meta'`, JSON.stringify({ seededAt: new Date().toISOString(), shiftedFrom: seededAt }));
  console.log(`Loaded demo snapshot (dates moved forward ${Math.round(secs / 3600)}h)`);
}
