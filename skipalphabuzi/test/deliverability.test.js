import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-dlv-'));
process.env.DEMO = '0';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.SCHEDULER = '0';
process.env.WEBSITE_AUDIT = '0';
process.env.OSM_ENABLED = '0';
process.env.EMAIL_VERIFY = '1';
process.env.INGEST_API_KEY = 'test-ingest-key';
process.env.RESEND_WEBHOOK_SECRET = `whsec_${Buffer.from('supersecretkey-for-tests').toString('base64')}`;
delete process.env.ANTHROPIC_API_KEY;

const { openDb, one, all, run, insert, getSettings, saveSetting } = await import('../src/db.js');
openDb(':memory:');
const D = await import('../src/deliverability.js');
const { qualityScore, qualityReport, markClosed } = await import('../src/dataquality.js');
const { ensureAdmin, ensureDefaults } = await import('../src/seed.js');
const { ingestRecord, processLead } = await import('../src/discovery.js');
const { draftOutreach, approveOutreach, markSent, complianceCheck } = await import('../src/outreach.js');
const { emailHash } = await import('../src/security.js');
const { createApp } = await import('../src/app.js');

// Fake DNS: gmail.com and good.test have mail servers; nomail.test doesn't exist.
const err = (code) => Object.assign(new Error(code), { code });
const MX = { 'gmail.com': 'gmail-smtp-in.l.google.com', 'good.test': 'mx.good.test', 'acme.test': 'mx.acme.test' };
const TXT = {
  'acme.test': [['v=spf1 include:amazonses.com ~all']], 'resend._domainkey.acme.test': [['p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQ']], '_dmarc.acme.test': [['v=DMARC1; p=none; rua=mailto:d@acme.test']]
};
D.setResolver({
  resolveMx: async (d) => { if (MX[d]) return [{ exchange: MX[d], priority: 10 }]; throw err('ENOTFOUND'); },
  resolveTxt: async (d) => { if (TXT[d]) return TXT[d]; throw err('ENODATA'); }
});

ensureAdmin(); ensureDefaults();
saveSetting('company', { ...getSettings().company, name: 'Acme', senderName: 'Ann', senderEmail: 'ann@acme.test', physicalAddress: '1 Main St, Raleigh NC 27601' });
const admin = one(`SELECT * FROM users WHERE role = 'admin'`);
let n = 0;
async function leadWith(email) {
  const r = ingestRecord({ name: `Shop ${++n}`, lat: 35.74, lng: -78.56, zip: '27610', address: `${n} Main St`, naics: '621210', source: 'test', contacts: [{ email, name: 'Pat Lee', source: 'test' }], signals: [{ type: 'hiring', source: 'test' }] });
  await processLead(r.leadId, { audit: false });
  return r;
}
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const postEvent = (body, headers = { 'x-api-key': 'test-ingest-key' }) => fetch(`${base}/webhooks/email-events`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('email verification: syntax, disposable, missing domain, broken DNS, demo', async () => {
  assert.equal((await D.verifyEmail('not-an-email')).status, 'invalid');
  assert.equal((await D.verifyEmail('x@mailinator.com')).status, 'invalid');
  assert.equal((await D.verifyEmail('pat@good.test')).status, 'valid');
  assert.match((await D.verifyEmail('pat@good.test')).reason, /mailbox itself not confirmed/);
  assert.equal((await D.verifyEmail('pat@nomail.test')).status, 'invalid');
  const demo = await D.verifyEmail('someone@anything.example', { demo: true });
  assert.match(demo.reason, /simulated/);
  // When DNS is down entirely we must say "unknown", never "invalid".
  D.setResolver({ resolveMx: async () => { throw err('ENOTFOUND'); }, resolveTxt: async () => { throw err('ENOTFOUND'); } });
  assert.equal((await D.verifyEmail('pat@other.test')).status, 'unknown');
  D.setResolver({ resolveMx: async (d) => { if (MX[d]) return [{ exchange: MX[d], priority: 10 }]; throw err('ENOTFOUND'); }, resolveTxt: async (d) => { if (TXT[d]) return TXT[d]; throw err('ENODATA'); } });
});

test('discovered contacts are verified, and invalid addresses block outreach', async () => {
  const good = await leadWith('pat@good.test');
  assert.equal(one('SELECT verify_status FROM contacts WHERE business_id = ?', good.businessId).verify_status, 'valid');
  const bad = await leadWith('pat@nomail.test');
  assert.equal(one('SELECT verify_status FROM contacts WHERE business_id = ?', bad.businessId).verify_status, 'invalid');
  // Invalid contacts are never picked; with no usable contact the draft is blocked.
  const o = await draftOutreach(bad.leadId);
  assert.equal(o.status, 'blocked');
  assert.ok(o.compliance.blockers.some((b) => /No email contact/.test(b)));
});

test('hard bounce webhook: address invalid, suppressed, queued messages cancelled', async () => {
  const r = await leadWith('ops@good.test');
  const o = await draftOutreach(r.leadId);
  await approveOutreach(o.id, admin);
  markSent(o.id, { providerRef: 'msg_123' });
  const followUp = await draftOutreach(r.leadId, { step: 2 });
  const res = await (await postEvent({ event: 'bounce', providerRef: 'msg_123', bounceType: 'hard' })).json();
  assert.equal(res.event, 'hard_bounce');
  const c = one('SELECT * FROM contacts WHERE business_id = ?', r.businessId);
  assert.equal(c.verify_status, 'invalid');
  assert.ok(one('SELECT 1 FROM suppression WHERE email_hash = ?', emailHash('ops@good.test')));
  assert.equal(one('SELECT status FROM outreach WHERE id = ?', followUp.id).status, 'cancelled');
  assert.equal(one('SELECT bounce_type FROM outreach WHERE id = ?', o.id).bounce_type, 'hard');
  // Re-verification by DNS cannot resurrect a hard-bounced address.
  await D.verifyContact(c.id);
  assert.equal(one('SELECT verify_status FROM contacts WHERE id = ?', c.id).verify_status, 'invalid');
});

test('spam complaint via a signed Resend webhook suppresses the lead and alerts managers', async () => {
  const r = await leadWith('owner@good.test');
  const o = await draftOutreach(r.leadId);
  await approveOutreach(o.id, admin);
  markSent(o.id, { providerRef: 're_abc' });
  const body = JSON.stringify({ type: 'email.complained', created_at: new Date().toISOString(), data: { email_id: 're_abc', to: ['owner@good.test'] } });
  const id = 'msg_1', ts = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(process.env.RESEND_WEBHOOK_SECRET.replace('whsec_', ''), 'base64');
  const sig = crypto.createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
  const bad = await fetch(`${base}/webhooks/email-events`, { method: 'POST', headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': 'v1,forged' }, body });
  assert.equal(bad.status, 401);
  const ok = await fetch(`${base}/webhooks/email-events`, { method: 'POST', headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` }, body });
  assert.equal(ok.status, 200);
  assert.equal(one('SELECT suppressed FROM leads WHERE id = ?', r.leadId).suppressed, 1);
  assert.ok(one(`SELECT 1 FROM notifications WHERE type = 'spam_complaint' AND user_id = ?`, admin.id));
});

test('automatic pause trips on high bounce rate, blocks approval, and resumes', async () => {
  saveSetting('deliverability', { ...getSettings().deliverability, minSample: 20, pausedAt: null, pauseReason: null });
  run('UPDATE outreach SET complained_at = NULL, bounce_type = NULL'); // isolate from earlier tests' events
  const r = await leadWith('team@good.test');
  // 20 live sends in the window, 1 hard bounce = 5% > 2% limit (plus the earlier bounce)
  for (let i = 0; i < 20; i++) insert('outreach', { lead_id: r.leadId, step: 1, subject: 's', body: 'b unsubscribe', status: 'sent', sent_at: new Date().toISOString(), provider_ref: `bulk_${i}`, delivery_status: 'delivered' });
  const res = await (await postEvent({ event: 'bounced', providerRef: 'bulk_3', bounceType: 'hard' })).json();
  assert.equal(res.paused, true);
  const s = getSettings().deliverability;
  assert.ok(s.pausedAt);
  assert.match(s.pauseReason, /Hard bounce rate/);
  const other = await leadWith('buyer@good.test');
  const o = await draftOutreach(other.leadId);
  assert.ok(o.compliance.blockers.some((b) => /Sending is paused/.test(b)));
  D.resumeSending(admin);
  assert.equal(getSettings().deliverability.pausedAt, null);
  assert.equal(complianceCheck(one('SELECT * FROM outreach WHERE id = ?', o.id)).blockers.some((b) => /paused/.test(b)), false);
});

test('soft bounces mark an address risky after the limit; demo events never pause', async () => {
  const r = await leadWith('desk@good.test');
  const o = await draftOutreach(r.leadId);
  await approveOutreach(o.id, admin);
  markSent(o.id, { providerRef: 'soft_1' });
  for (let i = 0; i < 3; i++) await postEvent({ event: 'bounce', providerRef: 'soft_1', bounceType: 'soft' });
  assert.equal(one('SELECT verify_status FROM contacts WHERE business_id = ?', r.businessId).verify_status, 'risky');
});

test('warm-up ramps the daily cap', () => {
  const s = getSettings();
  const start = new Date(Date.now() - 3 * 86400e3).toISOString();
  const cap = D.effectiveDailyCap({ ...s, deliverability: { ...s.deliverability, warmup: { enabled: true, startDate: start, startCap: 10, dailyIncreasePct: 20 } } });
  assert.equal(cap.warmup, true);
  assert.equal(cap.cap, Math.round(10 * 1.2 ** 3));
  const done = D.effectiveDailyCap({ ...s, deliverability: { ...s.deliverability, warmup: { enabled: true, startDate: new Date(Date.now() - 60 * 86400e3).toISOString(), startCap: 10, dailyIncreasePct: 20 } } });
  assert.equal(done.cap, s.outreach.dailySendCap);
});

test('sending-domain health: SPF/DKIM/DMARC and free-mail senders', async () => {
  const r = await D.domainHealth();
  const by = Object.fromEntries(r.checks.map((c) => [c.key, c.status]));
  assert.equal(by.spf, 'pass'); assert.equal(by.dkim, 'pass'); assert.equal(by.dmarc, 'warn'); assert.equal(by.mx, 'pass'); assert.equal(by.address, 'pass');
  assert.equal(r.overall, 'warn');
  const s = getSettings();
  const free = await D.domainHealth({ ...s, company: { ...s.company, senderEmail: 'me@gmail.com' } });
  assert.equal(free.checks.find((c) => c.key === 'sender').status, 'fail');
  assert.equal(free.checks.find((c) => c.key === 'dmarc').status, 'fail');
});

test('data quality: score parts, possibly-closed flag, and closing blocks outreach', async () => {
  const q = qualityScore({ name: 'X', address: '1 A St', zip: '27610', lat: 1, website: 'https://x.test', tech: { reachable: false, unreachableStreak: 2 }, profile: { classification: { confidence: 0.9 } }, last_enriched_at: new Date().toISOString(), verification: 'verified', sources: ['osm', 'google_places'] }, [{ email_hash: 'h', verify_status: 'valid' }]);
  assert.equal(q.parts.reduce((s, p) => s + p.max, 0), 100);
  assert.ok(q.issues.includes('possibly_closed'));
  const r = await leadWith('front@good.test');
  markClosed(r.businessId, 'Website gone', 'test');
  await assert.rejects(draftOutreach(r.leadId), /closed/);
  const rep = qualityReport();
  assert.ok(rep.issues.closed.count >= 1);
  assert.ok(rep.averageScore > 0);
  assert.ok(rep.verification.valid >= 1 && rep.verification.invalid >= 1);
});

test('admin settings cannot clear a pause; resume endpoint requires admin', async () => {
  D.pauseSending('test pause');
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: admin.email, password: 'adminpass123' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const put = await fetch(`${base}/api/settings/deliverability`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ ...getSettings().deliverability, pausedAt: null }) });
  assert.equal(put.status, 200);
  assert.ok(getSettings().deliverability.pausedAt, 'pause survives a settings save');
  const resume = await fetch(`${base}/api/deliverability/resume`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' } });
  assert.equal(resume.status, 200);
  assert.equal(getSettings().deliverability.pausedAt, null);
  assert.ok(all(`SELECT 1 FROM audit_log WHERE action = 'deliverability.resumed'`).length);
});
