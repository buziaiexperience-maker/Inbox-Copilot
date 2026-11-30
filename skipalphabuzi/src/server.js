import http from 'node:http';
import { config } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { ensureAdmin, ensureDefaults, seedDemo } from './seed.js';
import { startScheduler } from './scheduler.js';

openDb();
const created = ensureAdmin();
ensureDefaults();
const app = createApp();

// Open the port right away (hosts like Render wait for it), and serve a short
// "starting up" page until demo seeding has finished.
let ready = !config.demo;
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
  if (created) console.log(`Created admin user ${created}`);
}

if (config.demo) {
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
