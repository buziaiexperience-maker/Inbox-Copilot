import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-today-'));
process.env.DEMO = '0';
process.env.ADMIN_EMAIL = 'boss@acme.test';
process.env.ADMIN_PASSWORD = 'boss-password-123';
process.env.SCHEDULER = '0';
process.env.WEBSITE_AUDIT = '0';
process.env.OSM_ENABLED = '0';
process.env.EMAIL_VERIFY = '0';
delete process.env.ANTHROPIC_API_KEY;

const { openDb, one, run, insert, getSettings, saveSetting } = await import('../src/db.js');
openDb(':memory:');
const { syncAdminFromEnv, ensureDefaults } = await import('../src/seed.js');
const { hashPassword } = await import('../src/security.js');
const { submitInbound } = await import('../src/inbound.js');
const { draftOutreach } = await import('../src/outreach.js');
const { checkSlas } = await import('../src/sla.js');
const { today } = await import('../src/today.js');
const { createApp } = await import('../src/app.js');

syncAdminFromEnv(); ensureDefaults();
saveSetting('company', { ...getSettings().company, name: 'Acme', senderName: 'Ann', physicalAddress: '1 Main St, Raleigh NC', hqZip: '27610' });
const admin = one(`SELECT * FROM users WHERE role = 'admin'`);
const repA = { ...one('SELECT * FROM users WHERE id = ?', insert('users', { email: 'a@acme.test', name: 'Rep A', role: 'rep', pw_hash: hashPassword('rep-password-1') })) };
insert('users', { email: 'b@acme.test', name: 'Rep B', role: 'rep', pw_hash: hashPassword('rep-password-2') });
const group = (t, key) => t.groups.find((g) => g.key === key);

test('a fresh inbound request shows under "Respond now"; once missed, under "Overdue responses"', async () => {
  const r = await submitInbound('consultation', { name: 'Jo', email: 'jo@shop.test', business: 'Jo Shop', zip: '27610', interest: 'Booking', consent: true });
  const lead = one('SELECT lead_id FROM inbound_submissions WHERE id = ?', r.submissionId).lead_id;
  const owner = one('SELECT owner_id FROM leads WHERE id = ?', lead).owner_id;
  const ownerUser = one('SELECT * FROM users WHERE id = ?', owner);
  let t = today(ownerUser);
  assert.ok(group(t, 'respond').items.some((i) => i.leadId === lead));
  assert.ok(t.urgent >= 1);
  run(`UPDATE response_slas SET due_at = ? WHERE lead_id = ?`, new Date(Date.now() - 60e3).toISOString(), lead);
  checkSlas();
  t = today(ownerUser);
  assert.ok(group(t, 'overdue').items.some((i) => i.leadId === lead));
  assert.ok(group(t, 'tasks').items.some((i) => i.leadId === lead && /URGENT/.test(i.detail)), 'escalation task is due');
  // "My work" for the other rep doesn't show it; the team view does.
  const other = one(`SELECT * FROM users WHERE role = 'rep' AND id <> ?`, owner);
  assert.ok(!(group(today(other), 'overdue')?.items || []).some((i) => i.leadId === lead));
  assert.ok(group(today(admin, { scope: 'team' }), 'overdue').items.some((i) => i.leadId === lead));
});

test('drafts to approve appear only for people who can approve', async () => {
  const bid = insert('businesses', { name: 'Draft Co', norm_name: 'draftco', lat: 35.74, lng: -78.56, zip: '27610' });
  const lid = insert('leads', { business_id: bid, stage: 'qualified', score: 55, class: 'cold' });
  const { addContact } = await import('../src/discovery.js');
  addContact(bid, { email: 'owner@draftco.test', name: 'Dee', source: 'test' });
  const o = await draftOutreach(lid);
  assert.equal(o.status, 'pending_approval');
  assert.ok(group(today(admin), 'approve').items.some((i) => i.outreachId === o.id));
  assert.equal(group(today(repA), 'approve'), undefined, 'reps cannot approve by default');
});

test('hot leads not yet contacted are listed with a draft action', () => {
  const bid = insert('businesses', { name: 'Hot Co', norm_name: 'hotco', lat: 35.74, lng: -78.56, zip: '27610' });
  const lid = insert('leads', { business_id: bid, stage: 'qualified', score: 88, class: 'hot', owner_id: repA.id });
  const g = group(today(repA), 'ready');
  const it = g.items.find((i) => i.leadId === lid);
  assert.ok(it);
  assert.deepEqual(it.actions, ['draft']);
  run(`UPDATE businesses SET status = 'closed' WHERE id = ?`, bid);
  assert.ok(!(group(today(repA), 'ready')?.items || []).some((i) => i.leadId === lid), 'closed businesses drop off');
});

test('paused sending shows as an alert', () => {
  saveSetting('deliverability', { ...getSettings().deliverability, pausedAt: new Date().toISOString(), pauseReason: 'Hard bounce rate 5%' });
  assert.ok(today(admin).alerts.some((a) => /paused: Hard bounce rate 5%/.test(a.text)));
  saveSetting('deliverability', { ...getSettings().deliverability, pausedAt: null, pauseReason: null });
});

// ---------- HTTP: Today endpoint, compression and caching ----------
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

test('GET /api/today needs a session and respects scope', async () => {
  assert.equal((await fetch(`${base}/api/today`)).status, 401);
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'boss@acme.test', password: 'boss-password-123' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const t = await (await fetch(`${base}/api/today?scope=team`, { headers: { cookie } })).json();
  assert.equal(t.scope, 'team');
  assert.ok(t.groups.length >= 1);
});

test('static assets: versioned URLs cached for a year, index never cached, responses compressed', async () => {
  const idx = await fetch(`${base}/`);
  assert.equal(idx.headers.get('cache-control'), 'no-cache');
  const html = await idx.text();
  const js = html.match(/src="(\/app\.js\?v=[a-f0-9]{10})"/)[1];
  assert.match(html, /href="\/styles\.css\?v=[a-f0-9]{10}"/);
  assert.doesNotMatch(html, /leaflet/, 'map library is not loaded up front');
  const res = await new Promise((ok) => import('node:http').then(({ get }) => get(`${base}${js}`, { headers: { 'Accept-Encoding': 'gzip' } }, ok)));
  assert.equal(res.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(res.headers['content-encoding'], 'gzip');
  const chunks = []; for await (const c of res) chunks.push(c);
  const gz = Buffer.concat(chunks);
  const raw = zlib.gunzipSync(gz);
  assert.ok(gz.length < raw.length / 2, `compressed ${gz.length} vs ${raw.length}`);
  assert.equal((await fetch(`${base}/app.js`)).headers.get('cache-control'), 'no-cache', 'unversioned URL is revalidated');
  assert.match((await fetch(`${base}/vendor/leaflet/leaflet.js`)).headers.get('cache-control'), /max-age=604800/);
});

// ---------- Prospects: search over all leads, paging, bulk actions ----------
const loginAs = async (email, password) => (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie').split(';')[0];
const postJ = (p, body, cookie) => fetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('prospect search covers every lead, not just the first page; paging reports the true total', async () => {
  for (let i = 0; i < 130; i++) insert('leads', { business_id: insert('businesses', { name: `Filler ${i}`, norm_name: `filler${i}`, lat: 35.7, lng: -78.6, zip: '27610' }), score: 90 });
  insert('leads', { business_id: insert('businesses', { name: 'Needle Plumbing', norm_name: 'needleplumbing', lat: 35.7, lng: -78.6, zip: '27610' }), score: 1 });
  const cookie = await loginAs('boss@acme.test', 'boss-password-123');
  const found = await (await fetch(`${base}/api/leads?q=needle`, { headers: { cookie } })).json();
  assert.equal(found.total, 1, 'lowest-scored lead is still found by name');
  const page1 = await (await fetch(`${base}/api/leads?limit=100`, { headers: { cookie } })).json();
  assert.equal(page1.leads.length, 100);
  assert.ok(page1.total > 130);
  const page2 = await (await fetch(`${base}/api/leads?limit=200`, { headers: { cookie } })).json();
  assert.equal(page2.leads.length, 200 > page1.total ? page1.total : 200);
});

test('bulk actions: assign (managers only), move stage (lost needs a reason), mark closed, draft', async () => {
  const ids = Array.from({ length: 3 }, (_, i) => insert('leads', { business_id: insert('businesses', { name: `Bulk ${i}`, norm_name: `bulk${i}`, lat: 35.7, lng: -78.6, zip: '27610' }), stage: 'qualified', score: 50 }));
  const rep = await loginAs('a@acme.test', 'rep-password-1');
  assert.equal((await postJ('/api/leads/bulk', { ids, action: 'assign', params: { userId: repA.id } }, rep)).status, 403);
  const boss = await loginAs('boss@acme.test', 'boss-password-123');
  let r = await (await postJ('/api/leads/bulk', { ids, action: 'assign', params: { userId: repA.id } }, boss)).json();
  assert.equal(r.done, 3);
  assert.equal(one('SELECT COUNT(*) n FROM leads WHERE owner_id = ? AND id IN (?, ?, ?)', repA.id, ...ids).n, 3);
  r = await (await postJ('/api/leads/bulk', { ids, action: 'stage', params: { stage: 'lost' } }, rep)).json();
  assert.equal(r.failed, 3, 'lost without a reason is refused per lead');
  r = await (await postJ('/api/leads/bulk', { ids: ids.slice(0, 2), action: 'stage', params: { stage: 'lost', reasonCode: 'timing' } }, rep)).json();
  assert.equal(r.done, 2);
  assert.equal(one('SELECT lost_reason_code FROM leads WHERE id = ?', ids[0]).lost_reason_code, 'timing');
  r = await (await postJ('/api/leads/bulk', { ids: [ids[2]], action: 'close', params: { reason: 'confirmed closed' } }, rep)).json();
  assert.equal(r.done, 1);
  assert.equal(one('SELECT b.status FROM leads l JOIN businesses b ON b.id = l.business_id WHERE l.id = ?', ids[2]).status, 'closed');
  r = await (await postJ('/api/leads/bulk', { ids: [ids[2]], action: 'draft' }, rep)).json();
  assert.equal(r.done, 0, 'closed business cannot get a draft');
  assert.equal((await postJ('/api/leads/bulk', { ids: [], action: 'draft' }, rep)).status, 400);
  assert.equal((await postJ('/api/leads/bulk', { ids, action: 'delete' }, rep)).status, 400);
});
