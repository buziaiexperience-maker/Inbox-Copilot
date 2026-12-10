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
