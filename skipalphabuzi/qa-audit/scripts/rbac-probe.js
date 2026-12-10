// RBAC probe: boots the app in-process on a throwaway seeded database and calls every
// /api route as each role. Local only; no external network (providers disabled).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-rbac-'));
Object.assign(process.env, { DEMO: '1', ADMIN_EMAIL: 'admin@qa.test', ADMIN_PASSWORD: 'admin-pass-123456', SCHEDULER: '0', WEBSITE_AUDIT: '0', OSM_ENABLED: '0', EMAIL_VERIFY: '0' });
delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY; delete process.env.GOOGLE_PLACES_API_KEY;
const { openDb, insert } = await import('../../src/db.js');
openDb(path.join(process.env.DATA_DIR, 'qa.db'));
const { syncAdminFromEnv, ensureDefaults, seedDemo } = await import('../../src/seed.js');
const { hashPassword } = await import('../../src/security.js');
const { createApp } = await import('../../src/app.js');
syncAdminFromEnv(); ensureDefaults(); await seedDemo();
for (const r of ['viewer', 'rep', 'manager']) insert('users', { email: `${r}@qa.test`, name: r, role: r, pw_hash: hashPassword(`${r}-pass-123456`) });
const srv = createApp().listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const login = async (email, password) => (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie').split(';')[0];
const cookies = { viewer: await login('viewer@qa.test', 'viewer-pass-123456'), rep: await login('rep@qa.test', 'rep-pass-123456') };
const src = fs.readFileSync(new URL('../../src/app.js', import.meta.url), 'utf8');
const routes = [...src.matchAll(/app\.(get|post|put|patch|delete)\('(\/api\/[^']+)'/g)].map(([, m, p]) => ({ m: m.toUpperCase(), p }))
  .filter((r) => !r.p.startsWith('/api/public') && !r.p.startsWith('/api/auth'));
const fill = (p) => p.replace(':id', '1').replace(':name', 'scout').replace(':group', 'company');
const out = [];
for (const role of ['viewer', 'rep']) for (const r of routes) {
  if (r.m === 'POST' && /discover|providers\/test|domain-check|verify/.test(r.p) && role === 'rep') { out.push({ role, ...r, status: 'SKIP(network)' }); continue; }
  const res = await fetch(base + fill(r.p), { method: r.m, headers: { cookie: cookies[role], 'content-type': 'application/json' }, body: r.m === 'GET' ? undefined : '{}' });
  out.push({ role, ...r, status: res.status });
}
srv.close();
const lines = out.map((o) => `${o.role.padEnd(7)} ${o.m.padEnd(6)} ${o.p.padEnd(40)} ${o.status}`);
console.log(lines.join('\n'));
const viewerMut = out.filter((o) => o.role === 'viewer' && o.m !== 'GET' && typeof o.status === 'number' && o.status < 400);
console.log(`\nVIEWER mutations that succeeded (2xx/3xx): ${viewerMut.length}`); viewerMut.forEach((o) => console.log(`  ${o.m} ${o.p} -> ${o.status}`));
const viewerMut4 = out.filter((o) => o.role === 'viewer' && o.m !== 'GET' && o.status !== 403);
console.log(`VIEWER mutations not rejected with 403: ${viewerMut4.length}`); viewerMut4.forEach((o) => console.log(`  ${o.m} ${o.p} -> ${o.status}`));
process.exit(0);
