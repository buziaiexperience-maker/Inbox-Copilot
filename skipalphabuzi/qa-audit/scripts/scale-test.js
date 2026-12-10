// Scale test on a throwaway LOCAL database: bulk-insert N synthetic leads (marked is_demo=1,
// .example domains) and time the heaviest read endpoints, then run a concurrency burst.
// Usage: node --no-warnings qa-audit/scripts/scale-test.js 10000
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const N = Number(process.argv[2] || 10000);
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-scale-'));
Object.assign(process.env, { DEMO: '0', ADMIN_EMAIL: 'admin@qa.test', ADMIN_PASSWORD: 'admin-pass-123456', SCHEDULER: '0', WEBSITE_AUDIT: '0', OSM_ENABLED: '0', EMAIL_VERIFY: '0' });
delete process.env.ANTHROPIC_API_KEY;
const { openDb, getDb } = await import('../../src/db.js');
openDb(path.join(process.env.DATA_DIR, 'scale.db'));
const { syncAdminFromEnv, ensureDefaults } = await import('../../src/seed.js');
const { createApp } = await import('../../src/app.js');
syncAdminFromEnv(); ensureDefaults();
const conn = getDb();
const IND = ['healthcare', 'construction', 'real_estate', 'financial', 'legal', 'retail', 'hospitality', 'beauty'];
const STAGES = ['new', 'researching', 'qualified', 'contacted', 'engaged', 'meeting_booked', 'proposal', 'negotiation', 'won', 'lost', 'nurture'];
const t0 = Date.now();
conn.exec('BEGIN');
const bi = conn.prepare(`INSERT INTO businesses (name, norm_name, industry, subindustry, zip, lat, lng, website, domain, is_demo, verification) VALUES (?,?,?,?,?,?,?,?,?,1,'unverified')`);
const li = conn.prepare(`INSERT INTO leads (business_id, score, class, stage, distance_mi, is_demo, source, value) VALUES (?,?,?,?,?,1,'scale-test',?)`);
const si = conn.prepare(`INSERT INTO signals (business_id, type, category, title, source, observed_at, confidence, verification, is_demo) VALUES (?,?,?,?,?,?,?,?,1)`);
for (let i = 1; i <= N; i++) {
  const ind = IND[i % IND.length];
  const b = bi.run(`Scale Biz ${i}`, `scale biz ${i}`, ind, 'general', String(27600 + (i % 40)), 35.5 + (i % 997) / 1000, -78.9 + (i % 991) / 1000, `https://scale${i}.example`, `scale${i}.example`).lastInsertRowid;
  const score = (i * 37) % 100;
  li.run(b, score, score >= 80 ? 'hot' : score >= 60 ? 'warm' : score >= 30 ? 'cold' : 'low', STAGES[i % STAGES.length], (i % 500) / 10, (i % 7) * 500);
  if (i % 2 === 0) si.run(b, 'hiring', 'growth', `Hiring ${i}`, 'scale-test', new Date().toISOString(), 0.7, 'unverified');
}
conn.exec('COMMIT');
console.log(`seeded ${N} leads in ${Date.now() - t0} ms; db ${(fs.statSync(path.join(process.env.DATA_DIR, 'scale.db')).size / 1e6).toFixed(1)} MB; rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);

const srv = createApp().listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const cookie = (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@qa.test', password: 'admin-pass-123456' }) })).headers.get('set-cookie').split(';')[0];
const time = async (p) => { const s = performance.now(); const r = await fetch(base + p, { headers: { cookie } }); const b = await r.arrayBuffer(); return { ms: performance.now() - s, status: r.status, kb: b.byteLength / 1024 }; };
const EP = ['/api/leads?limit=100', '/api/leads?limit=100&q=Biz%2099', '/api/pipeline', '/api/dashboard', '/api/today', '/api/geo', '/api/revenue', '/api/sla/queue', '/api/data-quality', '/api/export/leads.csv'];
for (const p of EP) {
  const runs = []; for (let k = 0; k < 3; k++) runs.push(await time(p));
  runs.sort((a, b) => a.ms - b.ms);
  console.log(`${p.padEnd(34)} status ${runs[0].status}  median ${runs[1].ms.toFixed(0).padStart(6)} ms  ${runs[1].kb.toFixed(0).padStart(7)} KB`);
}
// Concurrency burst: 20 users x 5 requests on the leads list (event loop is single-threaded).
const burst = async (p, users = 20, each = 5) => {
  const lat = []; const s = performance.now();
  await Promise.all(Array.from({ length: users }, async () => { for (let k = 0; k < each; k++) { const r = await time(p); lat.push(r.ms); } }));
  lat.sort((a, b) => a - b);
  return { total: lat.length, wallMs: (performance.now() - s).toFixed(0), p50: lat[Math.floor(lat.length * 0.5)].toFixed(0), p95: lat[Math.floor(lat.length * 0.95)].toFixed(0), rps: (lat.length / ((performance.now() - s) / 1000)).toFixed(1) };
};
console.log('burst /api/leads?limit=50   ', JSON.stringify(await burst('/api/leads?limit=50')));
console.log('burst /api/dashboard        ', JSON.stringify(await burst('/api/dashboard', 10, 3)));
console.log(`rss after: ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
srv.close(); process.exit(0);
