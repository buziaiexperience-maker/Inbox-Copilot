import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-sla-'));
process.env.DEMO = '0';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.SCHEDULER = '0';
process.env.WEBSITE_AUDIT = '0';
process.env.OSM_ENABLED = '0';
process.env.EMAIL_VERIFY = '0';
process.env.TZ = 'America/New_York';
delete process.env.ANTHROPIC_API_KEY;

const { openDb, one, run, insert, getSettings, saveSetting } = await import('../src/db.js');
openDb(':memory:');
const { hashPassword } = await import('../src/security.js');
const { ensureAdmin, ensureDefaults } = await import('../src/seed.js');
const { addBusinessMinutes, checkSlas, slaStats } = await import('../src/sla.js');
const { submitInbound } = await import('../src/inbound.js');
const { approveOutreach, markSent, draftOutreach, recordResponse } = await import('../src/outreach.js');
const { bookMeeting } = await import('../src/agents.js');
const { moveStage } = await import('../src/pipeline.js');
const { createApp } = await import('../src/app.js');

ensureAdmin(); ensureDefaults();
const repA = insert('users', { email: 'a@rep.test', name: 'Rep A', role: 'rep', pw_hash: hashPassword('reppass1234') });
const repB = insert('users', { email: 'b@rep.test', name: 'Rep B', role: 'rep', pw_hash: hashPassword('reppass1234') });
saveSetting('company', { ...getSettings().company, name: 'TestCo', senderName: 'Tess', physicalAddress: '1 Main St, Raleigh NC 27601', hqZip: '27610' });

let n = 0;
const inbound = (form = 'consultation', extra = {}) => submitInbound(form, { name: 'Jo Doe', email: `jo${++n}@biz${n}.example`, business: `Biz ${n}`, zip: '27610', interest: 'Booking', consent: true, ...extra });
const slaFor = (submissionId) => one('SELECT r.* FROM response_slas r JOIN inbound_submissions s ON s.lead_id = r.lead_id WHERE s.id = ?', submissionId);
const leadFor = (submissionId) => one('SELECT lead_id FROM inbound_submissions WHERE id = ?', submissionId).lead_id;

test('business-hours deadlines skip nights and weekends', () => {
  const bh = { enabled: true, start: 8, end: 18, days: [1, 2, 3, 4, 5] };
  // Friday 2026-12-04 17:58 New York (22:58Z) + 5 business minutes → Monday 08:03 (13:03Z)
  assert.equal(addBusinessMinutes(new Date('2026-12-04T22:58:00Z'), 5, bh, 'America/New_York').toISOString(), '2026-12-07T13:03:00.000Z');
  // Saturday request → due Monday 08:05
  assert.equal(addBusinessMinutes(new Date('2026-12-05T15:00:00Z'), 5, bh, 'America/New_York').toISOString(), '2026-12-07T13:05:00.000Z');
  // 24/7 mode is plain addition
  assert.equal(addBusinessMinutes(new Date('2026-12-05T15:00:00Z'), 5, { enabled: false }).toISOString(), '2026-12-05T15:05:00.000Z');
});

test('a consultation request starts a 5-minute clock and assigns the least-loaded rep', async () => {
  const r1 = await inbound();
  const s1 = slaFor(r1.submissionId);
  assert.equal(s1.status, 'open');
  assert.equal(s1.signal_type, 'consultation_request');
  assert.equal(s1.target_minutes, 5);
  assert.ok(Math.abs(new Date(s1.due_at) - new Date(s1.started_at) - 5 * 60e3) < 1000);
  assert.ok([repA, repB].includes(s1.owner_id));
  assert.equal(one('SELECT owner_id FROM leads WHERE id = ?', s1.lead_id).owner_id, s1.owner_id);
  assert.ok(one(`SELECT 1 FROM notifications WHERE type = 'sla_started' AND user_id = ?`, s1.owner_id));
  const r2 = await inbound();
  assert.notEqual(slaFor(r2.submissionId).owner_id, s1.owner_id, 'second lead goes to the other rep');
});

test('a human response within the window is "met"; a later one is "missed"', async () => {
  const r = await inbound();
  const lead = leadFor(r.submissionId);
  const app = createApp().listen(0);
  const base = `http://127.0.0.1:${app.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@rep.test', password: 'reppass1234' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const res = await (await fetch(`${base}/api/leads/${lead}/respond`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ channel: 'call', note: 'Left voicemail' }) })).json();
  app.close();
  assert.equal(res.closedDeadlines, 1);
  assert.equal(res.sla.status, 'met');
  assert.equal(res.sla.response_channel, 'call');
  assert.ok(one(`SELECT 1 FROM activities WHERE lead_id = ? AND type = 'response_logged'`, lead));

  const late = await inbound();
  const lateLead = leadFor(late.submissionId);
  run(`UPDATE response_slas SET started_at = ?, due_at = ? WHERE lead_id = ?`, new Date(Date.now() - 20 * 60e3).toISOString(), new Date(Date.now() - 15 * 60e3).toISOString(), lateLead);
  bookMeeting(lateLead, { at: new Date(Date.now() + 864e5).toISOString(), actor: 'a@rep.test' });
  const s = one('SELECT * FROM response_slas WHERE lead_id = ? ORDER BY id', lateLead);
  assert.equal(s.status, 'missed');
  assert.ok(s.response_ms >= 20 * 60e3 - 1000);
  assert.equal(one(`SELECT COUNT(*) n FROM response_slas WHERE lead_id = ? AND status IN ('open','breached')`, lateLead).n, 0, 'a rep-booked meeting does not start a new clock');
});

test('missed deadlines are escalated to managers with an urgent task', async () => {
  const mgr = insert('users', { email: 'm@mgr.test', role: 'manager', pw_hash: hashPassword('mgrpass12345') });
  const r = await inbound();
  const lead = leadFor(r.submissionId);
  run(`UPDATE response_slas SET due_at = ? WHERE lead_id = ?`, new Date(Date.now() - 60e3).toISOString(), lead);
  const out = checkSlas();
  assert.ok(out.breached >= 1);
  const s = one('SELECT * FROM response_slas WHERE lead_id = ?', lead);
  assert.equal(s.status, 'breached');
  assert.ok(one(`SELECT 1 FROM notifications WHERE type = 'sla_escalation' AND user_id = ? AND lead_id = ?`, mgr, lead));
  assert.ok(one(`SELECT 1 FROM tasks WHERE lead_id = ? AND title LIKE 'URGENT%'`, lead));
  assert.equal(checkSlas().breached, 0, 'escalates once');
});

test('automatic acknowledgements never stop the clock; a real email does', async () => {
  const admin = one(`SELECT * FROM users WHERE role = 'admin'`);
  saveSetting('sla', { ...getSettings().sla, autoAck: { ...getSettings().sla.autoAck, enabled: true, approvedBy: admin.id, approvedAt: new Date().toISOString() } });
  const r = await inbound();
  const lead = leadFor(r.submissionId);
  const ack = one('SELECT * FROM outreach WHERE lead_id = ? AND step = 0', lead);
  assert.ok(ack, 'acknowledgement created from the approved template');
  assert.match(ack.body, /Hi Jo,/);
  assert.match(ack.body, /unsubscribe/i);
  assert.equal(ack.status, 'approved', 'manual send mode: waits to be sent');
  markSent(ack.id, { actor: 'a@rep.test' });
  assert.equal(slaFor(r.submissionId).status, 'open', 'ack does not count as a response');
  assert.equal(one('SELECT COUNT(*) n FROM outreach WHERE lead_id = ? AND step >= 1', lead).n, 0);
  const o = await draftOutreach(lead);
  await approveOutreach(o.id, admin);
  markSent(o.id, { actor: admin.email });
  assert.equal(slaFor(r.submissionId).status, 'met');
  saveSetting('sla', { ...getSettings().sla, autoAck: { ...getSettings().sla.autoAck, enabled: false } });
});

test('a positive reply starts a 1-hour clock; opting out or closing cancels clocks', async () => {
  const r = await inbound();
  const lead = leadFor(r.submissionId);
  const admin = one(`SELECT * FROM users WHERE role = 'admin'`);
  const o = await draftOutreach(lead);
  await approveOutreach(o.id, admin);
  markSent(o.id, { actor: admin.email });
  await recordResponse(o.id, 'Sounds good, can we talk Tuesday?');
  const open = one(`SELECT * FROM response_slas WHERE lead_id = ? AND status = 'open'`, lead);
  assert.equal(open.signal_type, 'email_reply_positive');
  assert.equal(open.target_minutes, 60);
  moveStage(lead, 'lost', { reason: 'went quiet', actor: 'test' });
  assert.equal(one('SELECT status FROM response_slas WHERE id = ?', open.id).status, 'cancelled');

  const r2 = await inbound();
  const lead2 = leadFor(r2.submissionId);
  const o2 = await draftOutreach(lead2);
  await approveOutreach(o2.id, admin);
  markSent(o2.id, { actor: admin.email });
  await recordResponse(o2.id, 'Please remove me from your list');
  assert.equal(one(`SELECT COUNT(*) n FROM response_slas WHERE lead_id = ? AND status IN ('open','breached')`, lead2).n, 0);
});

test('stats report median response, met rate and buckets', () => {
  const st = slaStats();
  assert.ok(st.total >= 6);
  assert.ok(st.medianMinutes != null && st.metRate != null);
  assert.equal(st.buckets.length, 7);
  assert.equal(st.buckets.reduce((s, b) => s + b.n, 0) <= st.total, true);
  assert.ok(st.byOwner.length >= 1);
});

test('historical signals do not start clocks; disabling the feature stops new clocks', async () => {
  const before = one('SELECT COUNT(*) n FROM response_slas').n;
  const { ingestRecord } = await import('../src/discovery.js');
  ingestRecord({ name: 'Old Post LLC', lat: 35.74, lng: -78.56, source: 'test', signals: [{ type: 'recommendation_request', source: 'test', observedAt: new Date(Date.now() - 5 * 864e5).toISOString() }] });
  assert.equal(one('SELECT COUNT(*) n FROM response_slas').n, before);
  saveSetting('sla', { ...getSettings().sla, enabled: false });
  await inbound();
  assert.equal(one('SELECT COUNT(*) n FROM response_slas').n, before);
  saveSetting('sla', { ...getSettings().sla, enabled: true });
});

