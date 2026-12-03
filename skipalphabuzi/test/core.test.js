import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-'));
process.env.DEMO = '1';
process.env.SCHEDULER = '0';
process.env.WEBSITE_AUDIT = '0';
process.env.OSM_ENABLED = '0';
process.env.EMAIL_VERIFY = '0'; // no live DNS in tests (deliverability tests mock it)
delete process.env.ANTHROPIC_API_KEY;
delete process.env.GOOGLE_PLACES_API_KEY;

const { openDb, one, all, insert, getSettings, saveSetting } = await import('../src/db.js');
openDb(':memory:');
const { haversineMi, pointInPolygon } = await import('../src/geo.js');
const { classify } = await import('../src/industries.js');
const { computeScore } = await import('../src/scoring.js');
const { ingestRecord, processLead } = await import('../src/discovery.js');
const { analyzeHtml, needsFromTech } = await import('../src/enrich.js');
const { draftOutreach, approveOutreach, markSent, recordResponse, rulesClassify, unsubscribe, complianceCheck } = await import('../src/outreach.js');
const { unsubToken } = await import('../src/security.js');
const { parseCommand, ask } = await import('../src/assistant.js');
const osm = await import('../src/providers/osm.js');
const gp = await import('../src/providers/googlePlaces.js');
const { ensureAdmin, ensureDefaults, seedDemo } = await import('../src/seed.js');
const { createApp, parseCsv } = await import('../src/app.js');

ensureAdmin(); ensureDefaults();
const settings = () => getSettings();
const day = (n) => new Date(Date.now() - n * 86400e3).toISOString();

test('geo: distance and polygon membership', () => {
  assert.ok(Math.abs(haversineMi({ lat: 35.7727, lng: -78.6389 }, { lat: 35.997, lng: -78.8986 }) - 21.3) < 1.5);
  const sq = [[-78.7, 35.7], [-78.6, 35.7], [-78.6, 35.8], [-78.7, 35.8]];
  assert.equal(pointInPolygon({ lat: 35.75, lng: -78.65 }, sq), true);
  assert.equal(pointInPolygon({ lat: 35.85, lng: -78.65 }, sq), false);
});

test('industry classification uses NAICS, then provider tags, then keywords', () => {
  assert.equal(classify({ naics: '621610' }).subindustry, 'home_care');
  assert.equal(classify({ name: 'Joe', osmTags: { office: 'lawyer' } }).industry, 'legal');
  const kw = classify({ name: 'Smith Roofing & Heating' });
  assert.equal(kw.industry, 'construction');
  assert.match(kw.basis, /inference/);
});

const biz = { id: 1, name: 'X', industry: 'healthcare', employees_est: 20, founded_year: 2015, sources: '["osm"]', verification: 'unverified', website: 'https://x.example' };
const icp = { id: 1, name: 'ICP', active: 1, industries: '["healthcare"]', min_employees: 1, max_employees: 100, needs: '["no_online_booking"]', max_distance_mi: 25 };
const sig = (type, category, conf, d = 3) => ({ type, category, title: type, confidence: conf, observed_at: day(d) });

test('scoring: contact data + inferred needs alone never make a lead warm', () => {
  const r = computeScore({ business: biz, lead: { distance_mi: 1 }, icps: [icp], contacts: [{ email_hash: 'h', is_role_account: 0 }], settings: settings(),
    signals: [sig('no_online_booking', 'inferred_need', 0.9), sig('website_outdated', 'inferred_need', 0.9), sig('hiring', 'trigger_event', 0.9), sig('expansion', 'trigger_event', 0.9)] });
  assert.ok(r.score <= 59, `score ${r.score}`);
  assert.equal(r.class, 'cold');
  assert.equal(r.factors.length, 10);
  assert.equal(r.factors.reduce((s, f) => s + f.weight, 0), 100);
});

test('scoring: verified intent can make a lead hot, with an explanation', () => {
  const r = computeScore({ business: { ...biz, verification: 'verified' }, lead: { distance_mi: 1 }, icps: [icp], contacts: [{ email_hash: 'h', is_role_account: 0 }], settings: settings(),
    signals: [sig('consultation_request', 'verified_intent', 0.95, 1), sig('email_reply_positive', 'engagement', 0.9, 1), sig('no_online_booking', 'inferred_need', 0.9)] });
  assert.ok(r.score >= 80, `score ${r.score}`);
  assert.equal(r.class, 'hot');
  assert.equal(r.recommendedAction.action, 'respond_now');
  assert.ok(r.why.some((w) => /Verified intent/.test(w)));
});

test('scoring: engagement alone is capped below hot', () => {
  const r = computeScore({ business: { ...biz, verification: 'verified' }, lead: { distance_mi: 1 }, icps: [icp], contacts: [{ email_hash: 'h', is_role_account: 0 }], settings: settings(),
    signals: [sig('email_reply_positive', 'engagement', 1, 0), sig('website_outdated', 'inferred_need', 1), sig('no_online_booking', 'inferred_need', 1), sig('hiring', 'trigger_event', 1, 0)] });
  assert.ok(r.score <= 79);
});

test('website audit detects real deficiencies from HTML', () => {
  const html = '<html><head><title>Joe</title><meta name="generator" content="WordPress 4.9.8"></head><body>© 2016 Joe<script src="jquery-1.12.4.min.js"></script></body></html>';
  const t = analyzeHtml(html, { https: false, responseMs: 5000, bytes: html.length });
  const types = needsFromTech(t, 'http://joe.example').map((n) => n.type);
  for (const k of ['website_no_https', 'website_not_mobile', 'website_outdated', 'outdated_tech', 'website_slow', 'no_online_booking']) assert.ok(types.includes(k), k);
  assert.deepEqual(needsFromTech(null, null).map((n) => n.type), ['website_missing']);
});

test('provider parsers: OSM and Google Places', () => {
  const o = osm.parse({ type: 'node', id: 5, lat: 35.7, lon: -78.6, tags: { name: 'Bright Smiles', amenity: 'dentist', 'addr:postcode': '27610', website: 'https://bs.example', start_date: '2019' } });
  assert.equal(o.zip, '27610'); assert.equal(o.foundedYear, 2019); assert.equal(o.sourceUrl, 'https://www.openstreetmap.org/node/5');
  assert.equal(osm.parse({ type: 'node', id: 6, lat: 1, lon: 1, tags: { name: 'Lot', amenity: 'parking' } }), null);
  const q = osm.buildQuery({ center: { lat: 35, lng: -78 }, radiusMi: 10, industries: ['healthcare'] });
  assert.match(q, /nwr\["amenity"~"\^\(clinic\|doctors\|dentist\)\$"\]\["name"\]\(34\.855\d*,-78\.17\d*,35\.144\d*,-77\.82\d*\);/);
  assert.equal((q.match(/nwr\[/g) || []).length, 2, 'one clause per OSM key (amenity, healthcare)');
  const g = gp.parse({ id: 'abc', displayName: { text: 'Acme' }, location: { latitude: 1, longitude: 2 }, types: ['plumber'], businessStatus: 'OPERATIONAL', addressComponents: [{ types: ['postal_code'], longText: '27601' }] });
  assert.equal(g.zip, '27601'); assert.equal(g.cacheDays, 30);
  assert.match(gp.parse({ id: 'x', displayName: { text: 'Gone' }, businessStatus: 'CLOSED_PERMANENTLY' }).closed, /Permanently closed/);
  assert.equal(gp.parse({ id: 'y', businessStatus: 'CLOSED_TEMPORARILY' }), null);
});

test('dedupe merges the same business from two sources', () => {
  const a = ingestRecord({ name: 'Copper Kettle Cafe LLC', lat: 35.77, lng: -78.64, zip: '27601', website: 'https://www.copperkettle.example', source: 'osm', externalId: 'osm:node/1' });
  const b = ingestRecord({ name: 'Copper Kettle Cafe', lat: 35.7701, lng: -78.6401, website: 'http://copperkettle.example/menu', source: 'google_places', externalId: 'gplaces:1' });
  assert.equal(a.created, true); assert.equal(b.created, false); assert.equal(b.businessId, a.businessId);
  const row = one('SELECT sources, verification FROM businesses WHERE id = ?', a.businessId);
  assert.deepEqual(JSON.parse(row.sources).sort(), ['google_places', 'osm']);
  assert.equal(row.verification, 'verified');
});

test('outreach: compliance gate, approval, reply handling, unsubscribe', async () => {
  const r = ingestRecord({ name: 'Bluefinch Dental', lat: 35.74, lng: -78.56, zip: '27610', naics: '621210', source: 'test', contacts: [{ email: 'owner@bluefinch.example', name: 'Ann Lee', title: 'Owner', source: 'test' }], signals: [{ type: 'hiring', source: 'test', detail: 'front desk' }] }, { center: { lat: 35.7448, lng: -78.5655 }, refLabel: 'test' });
  await processLead(r.leadId, { audit: false });
  const admin = one(`SELECT * FROM users WHERE role = 'admin'`);
  saveSetting('company', { ...getSettings().company, physicalAddress: '' });
  const blocked = await draftOutreach(r.leadId);
  assert.equal(blocked.status, 'blocked', 'no physical address configured yet');
  assert.ok(blocked.compliance.blockers.some((b) => /physical/i.test(b)));
  saveSetting('company', { ...getSettings().company, physicalAddress: '1 Test St, Raleigh NC', senderName: 'T', name: 'TestCo' });
  const o = await draftOutreach(r.leadId);
  assert.equal(o.status, 'pending_approval');
  assert.match(o.body, /unsubscribe/i);
  assert.match(o.body, /Ann/);
  await assert.rejects(approveOutreach(o.id, { ...admin, role: 'rep' }), /cannot approve/);
  await approveOutreach(o.id, admin);
  markSent(o.id);
  assert.equal(one('SELECT stage FROM leads WHERE id = ?', r.leadId).stage, 'outreach');
  const c = await recordResponse(o.id, 'Sounds good — can we talk Thursday?');
  assert.equal(c.classification, 'positive');
  assert.equal(one('SELECT stage FROM leads WHERE id = ?', r.leadId).stage, 'engaged');
  // unsubscribe link: bad token rejected, good token suppresses and blocks further drafts
  const contactId = one('SELECT contact_id FROM outreach WHERE id = ?', o.id).contact_id;
  assert.equal(unsubscribe(r.leadId, contactId, 'nope'), false);
  assert.equal(unsubscribe(r.leadId, contactId, unsubToken(r.leadId, contactId)), true);
  assert.equal(one('SELECT suppressed, stage FROM leads WHERE id = ?', r.leadId).suppressed, 1);
  await assert.rejects(draftOutreach(r.leadId), /opted out/);
});

test('reply classifier rules', () => {
  assert.equal(rulesClassify('Please remove me from your list').classification, 'unsubscribe');
  assert.equal(rulesClassify('Not interested, thanks').classification, 'negative');
  assert.equal(rulesClassify('I am out of office until Monday').classification, 'out_of_office');
});

test('assistant parses the documented example requests', () => {
  const p = (t) => parseCommand(t).map(([n, i]) => ({ n, ...i }));
  const a = p('Find healthcare businesses within 25 miles of ZIP code 27610');
  assert.deepEqual([a[0].n, a[1].n], ['discover_businesses', 'search_leads']);
  assert.equal(a[1].industry, 'healthcare'); assert.equal(a[1].radius_mi, 25); assert.equal(a[1].zip, '27610');
  const b = p('Identify 50 construction companies with outdated websites')[0];
  assert.equal(b.industry, 'construction'); assert.equal(b.need_group, 'outdated_website'); assert.equal(b.limit, 50);
  assert.equal(p('Show businesses that recently opened within my territory')[0].need_group, 'recently_opened');
  assert.deepEqual(p('Identify my highest-priority warm leads')[0].classes, ['hot', 'warm']);
  assert.equal(p('Find businesses that may benefit from AI automation')[0].need_group, 'ai_automation');
  assert.equal(p('Generate personalized outreach for qualified prospects')[0].n, 'draft_outreach');
  assert.equal(p('Show which industries have the highest conversion rates')[0].n, 'conversion_by_industry');
  assert.equal(p('Identify opportunities that require immediate follow-up')[0].n, 'followups_needed');
  assert.equal(p('Recommend the next best action for each opportunity')[0].n, 'next_best_actions');
  assert.equal(p('Create a weekly sales performance report')[0].n, 'weekly_report');
  assert.equal(p('Send the outreach campaign')[0].n, 'pending_approvals');
});

test('csv parser handles quotes', () => {
  assert.deepEqual(parseCsv('name,city\n"Smith, Jones & Co",Raleigh\n'), [{ name: 'Smith, Jones & Co', city: 'Raleigh' }]);
});

// ---------- HTTP ----------
let server, base, cookie;
before(async () => {
  await seedDemo();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@skipalphabuzi.local', password: 'demo' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(() => server?.close());
const get = (p, c = cookie) => fetch(base + p, { headers: { cookie: c } });
const postJ = (p, body, c = cookie) => fetch(base + p, { method: 'POST', headers: { cookie: c, 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('demo seed produces labeled data and a coherent dashboard', async () => {
  const d = await (await get('/api/dashboard')).json();
  assert.ok(d.kpis.totalLeads > 100);
  assert.equal(d.includesDemo, true);
  assert.ok(d.kpis.outreachSent > 0 && d.kpis.won > 0);
  assert.equal(one('SELECT COUNT(*) n FROM leads WHERE is_demo = 1 AND source = ?', 'demo').n > 0, true);
  const live = await (await get('/api/dashboard?demo=exclude')).json();
  assert.ok(live.kpis.totalLeads < d.kpis.totalLeads);
  // Warm/hot only with evidence
  for (const l of all(`SELECT l.id, b.id bid FROM leads l JOIN businesses b ON b.id = l.business_id WHERE l.class IN ('warm','hot')`))
    assert.ok(one(`SELECT COUNT(*) n FROM signals WHERE business_id = ? AND category IN ('verified_intent','engagement')`, l.bid).n > 0, `lead ${l.id}`);
});

test('API requires auth and enforces roles', async () => {
  assert.equal((await fetch(`${base}/api/leads`)).status, 401);
  insert('users', { email: 'viewer@t.local', role: 'viewer', pw_hash: (await import('../src/security.js')).hashPassword('viewerpass1') });
  const r = await postJ('/api/auth/login', { email: 'viewer@t.local', password: 'viewerpass1' }, '');
  const vc = r.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/api/leads', vc)).status, 200);
  assert.equal((await postJ('/api/territories', { name: 'x', type: 'radius' }, vc)).status, 403);
  assert.equal((await fetch(`${base}/api/settings/company`, { method: 'PUT', headers: { cookie: vc, 'content-type': 'application/json' }, body: '{}' })).status, 403);
});

test('assistant: consequential actions need confirmation', async () => {
  const user = one(`SELECT * FROM users WHERE role = 'admin'`);
  const r = await ask('Send the outreach campaign', user);
  const confirm = r.results.find((x) => x.type === 'confirm');
  assert.ok(confirm, 'should propose, not send');
  const sentBefore = one(`SELECT COUNT(*) n FROM outreach WHERE status = 'sent'`).n;
  assert.equal(one(`SELECT COUNT(*) n FROM outreach WHERE status = 'sent'`).n, sentBefore);
  const res = await (await postJ(`/api/assistant/confirm/${confirm.data.id}`, {})).json();
  assert.ok(res.done);
  const found = await ask('Find healthcare businesses within 25 miles of ZIP code 27610', user);
  assert.ok(found.results.find((x) => x.type === 'leads').data.leads.every((l) => l.distance_mi <= 25));
});

test('inbound form requires consent, then creates a routed lead with verified intent', async () => {
  const bad = await fetch(`${base}/api/public/inbound/consultation`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@b.example', business: 'B' }) });
  assert.equal(bad.status, 400);
  const ok = await (await fetch(`${base}/api/public/inbound/consultation`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'pat@wrenfield-hvac.example', name: 'Pat', business: 'Wrenfield Heating & Air', zip: '27610', interest: 'Online booking', consent: true }) })).json();
  assert.ok(ok.routed);
  const lead = one('SELECT l.* FROM inbound_submissions s JOIN leads l ON l.id = s.lead_id WHERE s.id = ?', ok.submissionId);
  assert.equal(lead.stage, 'engaged');
  assert.ok(['warm', 'hot'].includes(lead.class));
  const sub = one('SELECT consent FROM inbound_submissions WHERE id = ?', ok.submissionId);
  assert.equal(sub.consent, 1);
});

test('CSV export neutralizes formula injection', async () => {
  insert('businesses', { name: '=HYPERLINK("x")', norm_name: 'x', lat: 35.7, lng: -78.6 });
  insert('leads', { business_id: one('SELECT MAX(id) id FROM businesses').id });
  const csv = await (await get('/api/export/leads.csv')).text();
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
});

test('lost deals require a reason', async () => {
  const id = one(`SELECT id FROM leads WHERE stage = 'qualified' LIMIT 1`).id;
  assert.equal((await postJ(`/api/leads/${id}/stage`, { stage: 'lost' })).status, 400);
  assert.equal((await postJ(`/api/leads/${id}/stage`, { stage: 'lost', reason: 'budget' })).status, 200);
});
