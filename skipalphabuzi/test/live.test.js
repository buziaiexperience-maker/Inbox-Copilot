// End-to-end "go live" path with real-shaped provider responses (no network): OpenStreetMap +
// Google Places discovery, cross-source dedupe, classification, website audits, MX verification,
// closed-business detection, cost tagging, scoring — in production (non-demo) mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-live-'));
process.env.DEMO = '0';
process.env.ADMIN_EMAIL = 'owner@realco.test';
process.env.ADMIN_PASSWORD = 'a-real-password-123';
process.env.DATA_ENCRYPTION_KEY = 'render-generated-passphrase-QmFzZTY0IHN0eWxlIGJ1dCBub3QgMzIgYnl0ZXM';
process.env.GOOGLE_PLACES_API_KEY = 'test-places-key';
process.env.SCHEDULER = '0';
process.env.WEBSITE_AUDIT = '1';
process.env.OSM_ENABLED = '1';
process.env.EMAIL_VERIFY = '1';
delete process.env.ANTHROPIC_API_KEY;

const { openDb, one, all, insert, getSettings, saveSetting } = await import('../src/db.js');
openDb(':memory:');
const { encrypt, decrypt } = await import('../src/security.js');
const { setResolver } = await import('../src/deliverability.js');
const { ensureAdmin, ensureDefaults } = await import('../src/seed.js');
const { discover } = await import('../src/discovery.js');
const { runAgent } = await import('../src/agents.js');

setResolver({
  resolveMx: async (d) => { if (['gmail.com', 'brightsmiles.test', 'oakplumbing.test'].includes(d)) return [{ exchange: `mx.${d}`, priority: 10 }]; throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }); },
  resolveTxt: async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }); }
});

const OVERPASS = { elements: [
  { type: 'node', id: 101, lat: 35.7452, lon: -78.5601, tags: { name: 'Bright Smiles Dental', amenity: 'dentist', website: 'http://www.brightsmiles.test', phone: '+1 919 555 2001', email: 'office@brightsmiles.test', 'addr:housenumber': '12', 'addr:street': 'Poole Rd', 'addr:city': 'Raleigh', 'addr:postcode': '27610' } },
  { type: 'way', id: 202, center: { lat: 35.7501, lon: -78.5702 }, tags: { name: 'Oak Plumbing Co', craft: 'plumber', website: 'https://oakplumbing.test', 'addr:postcode': '27610', start_date: '2024-03' } },
  { type: 'node', id: 303, lat: 35.7400, lon: -78.5650, tags: { name: 'Hart & Lowe Attorneys', office: 'lawyer', 'addr:postcode': '27610' } },
  { type: 'node', id: 404, lat: 35.7410, lon: -78.5660, tags: { name: 'Lot B', amenity: 'parking' } },
  { type: 'node', id: 505, lat: 35.7420, lon: -78.5670, tags: { amenity: 'restaurant' } },
  { type: 'node', id: 606, lat: 35.7480, lon: -78.5550, tags: { name: 'Gone Grill', amenity: 'restaurant', website: 'https://gonegrill.test', 'addr:postcode': '27610' } }
] };
const PLACES = { places: [
  // Same business as OSM node 101 (matched by website domain) — should merge, not duplicate.
  { id: 'gp-1', displayName: { text: 'Bright Smiles Dental' }, formattedAddress: '12 Poole Rd, Raleigh, NC 27610', location: { latitude: 35.74521, longitude: -78.56012 }, types: ['dentist'], websiteUri: 'https://brightsmiles.test/', nationalPhoneNumber: '(919) 555-2001', businessStatus: 'OPERATIONAL', addressComponents: [{ types: ['postal_code'], longText: '27610' }, { types: ['locality'], longText: 'Raleigh' }] },
  { id: 'gp-2', displayName: { text: 'Capital Tire & Auto' }, formattedAddress: '900 New Bern Ave, Raleigh, NC 27610', location: { latitude: 35.7700, longitude: -78.6100 }, types: ['car_repair'], businessStatus: 'OPERATIONAL', addressComponents: [{ types: ['postal_code'], longText: '27610' }] },
  // OSM still lists it, Google says permanently closed → existing record is marked closed.
  { id: 'gp-3', displayName: { text: 'Gone Grill' }, location: { latitude: 35.7480, longitude: -78.5550 }, types: ['restaurant'], websiteUri: 'https://gonegrill.test', businessStatus: 'CLOSED_PERMANENTLY', addressComponents: [{ types: ['postal_code'], longText: '27610' }] }
] };
const OLD_SITE = '<html><head><title>Bright Smiles</title><meta name="generator" content="WordPress 4.9.2"></head><body>Call us! © 2016 Bright Smiles<script src="/js/jquery-1.11.3.min.js"></script></body></html>';
const NEW_SITE = '<html><head><title>Oak Plumbing</title><meta name="viewport" content="width=device-width"><meta name="description" content="x"></head><body><a href="https://calendly.com/oak">Book online</a><form><input name="email"></form> © 2026</body></html>';

const calls = [];
async function fakeFetch(url, opts = {}) {
  const u = String(url);
  calls.push(u);
  const json = (obj) => ({ ok: true, status: 200, url: u, json: async () => obj, text: async () => JSON.stringify(obj) });
  const html = (body, finalUrl = u) => ({ ok: true, status: 200, url: finalUrl, text: async () => body, json: async () => ({}) });
  if (u.includes('overpass')) { assert.match(new URLSearchParams(String(opts.body)).get('data'), /\(35\.599\d*,-78\.74\d*,35\.889\d*,-78\.38\d*\)/); return json(OVERPASS); }
  if (u.startsWith('https://places.googleapis.com/')) { assert.equal(opts.headers['X-Goog-Api-Key'], 'test-places-key'); return json(PLACES); }
  if (u.endsWith('/robots.txt')) return { ok: false, status: 404, text: async () => '' };
  if (u.startsWith('https://www.brightsmiles.test') || u.startsWith('https://brightsmiles.test')) throw new Error('TLS handshake failed');
  if (u.startsWith('http://www.brightsmiles.test') || u.startsWith('http://brightsmiles.test')) return html(OLD_SITE);
  if (u.startsWith('https://oakplumbing.test')) return html(NEW_SITE);
  if (u.includes('gonegrill.test')) throw new Error('getaddrinfo ENOTFOUND gonegrill.test');
  throw new Error(`unexpected fetch ${u}`);
}

test('passphrase-style encryption keys work', () => {
  const blob = encrypt('owner@business.test');
  assert.equal(decrypt(blob), 'owner@business.test');
});

test('production mode: real admin, no demo data', () => {
  assert.equal(ensureAdmin(), 'owner@realco.test');
  ensureDefaults();
  assert.equal(one('SELECT COUNT(*) n FROM users').n, 1);
  assert.equal(one('SELECT COUNT(*) n FROM leads').n, 0);
});

test('discovery on a real-shaped territory: OSM + Google, dedupe, audits, verification, closures', async () => {
  saveSetting('automation', { ...getSettings().automation, providers: ['osm', 'google_places'] });
  const tid = insert('territories', { name: 'SE Raleigh 10 mi', type: 'radius', zips: ['27610'], center_lat: 35.7448, center_lng: -78.5655, radius_mi: 10, daily_target: 25 });
  const stats = await discover({ territory: one('SELECT * FROM territories WHERE id = ?', tid), fetchImpl: fakeFetch });
  assert.deepEqual(stats.errors, []);
  assert.deepEqual(stats.providers.map((p) => p.provider), ['osm', 'google_places']);
  assert.equal(stats.found, 7, '6 OSM elements minus parking/nameless = 4, plus 3 Google places');
  assert.equal(stats.new, 5); // dental, plumbing, law firm, gone grill (OSM) + tire shop (Google)
  assert.equal(stats.duplicates, 1, 'Google dental merged into the OSM record');
  assert.equal(stats.closedDetected, 1);

  const dental = one(`SELECT * FROM businesses WHERE norm_name = 'brightsmilesdental'`);
  assert.deepEqual(JSON.parse(dental.sources).sort(), ['google_places', 'osm']);
  assert.equal(dental.verification, 'verified');
  assert.equal(dental.industry, 'healthcare');
  const sig = all('SELECT type FROM signals WHERE business_id = ?', dental.id).map((s) => s.type);
  for (const t of ['website_no_https', 'website_not_mobile', 'website_outdated', 'outdated_tech']) assert.ok(sig.includes(t), `dental should show ${t}, got ${sig}`);
  const contact = one('SELECT * FROM contacts WHERE business_id = ?', dental.id);
  assert.equal(decrypt(contact.email_enc), 'office@brightsmiles.test');
  assert.equal(contact.verify_status, 'valid');
  assert.equal(contact.is_role_account, 1);

  const plumb = one(`SELECT * FROM businesses WHERE norm_name = 'oakplumbing'`);
  assert.equal(plumb.industry, 'construction');
  assert.equal(JSON.parse(plumb.tech).onlineBooking, true);
  assert.ok(!all('SELECT type FROM signals WHERE business_id = ?', plumb.id).some((s) => s.type === 'website_not_mobile'), 'modern site: no false positive');

  assert.equal(one(`SELECT industry FROM businesses WHERE norm_name = 'hartandloweattorneys'`).industry, 'legal');
  assert.equal(one(`SELECT industry FROM businesses WHERE norm_name = 'capitaltireandauto'`).industry, 'automotive');
  const grill = one(`SELECT * FROM businesses WHERE norm_name = 'gonegrill'`);
  assert.equal(grill.status, 'closed');
  assert.match(grill.status_reason, /Permanently closed/);

  const cost = one(`SELECT * FROM costs WHERE source = 'google_places'`);
  assert.ok(cost && cost.amount > 0, 'Google Places spend is logged and tagged');
  for (const l of all('SELECT * FROM leads')) {
    assert.equal(l.is_demo, 0);
    assert.ok(l.score > 0 && l.distance_mi != null);
    assert.ok(['cold', 'low'].includes(l.class), 'no intent evidence yet, so nothing is warm or hot');
  }
  assert.ok(!calls.some((u) => /demo|\.example/.test(u)), 'no demo data touched');
});

test('daily data-quality agent runs cleanly on real data', async () => {
  const r = await runAgent('data_quality', 'test');
  assert.ok(r.averageQuality > 0);
  assert.equal(r.sendingPaused, false);
});

test('go-live checklist: detects a mounted disk, flags missing setup', async () => {
  const { storageStatus, setupStatus } = await import('../src/golive.js');
  const dir = path.resolve(process.env.DATA_DIR);
  assert.equal(storageStatus(`overlay / overlay rw 0 0\n/dev/sdb1 ${dir} ext4 rw 0 0\n`).status, 'pass');
  assert.equal(storageStatus(`overlay / overlay rw 0 0\ntmpfs ${dir} tmpfs rw 0 0\n`).status, 'warn', 'RAM disks are not persistent');
  process.env.RENDER = 'true';
  assert.equal(storageStatus('overlay / overlay rw 0 0\n').status, 'fail', 'on Render without a disk');
  delete process.env.RENDER;
  const s = setupStatus();
  const by = Object.fromEntries(s.items.map((i) => [i.key, i.status]));
  assert.equal(by.demo, 'pass');
  assert.equal(by.company, 'fail', 'no postal address / sender yet');
  assert.equal(by.territory, 'pass');
  assert.equal(by.google, 'pass');
  assert.equal(s.ready, false);
  assert.ok(s.blockers.includes('Company details'));
});

test('OpenStreetMap: falls back to a mirror when the main server is unreachable, and explains why', async () => {
  const osm = await import('../src/providers/osm.js');
  const tried = [];
  const flaky = async (url) => {
    tried.push(new URL(url).host);
    if (url.includes('overpass-api.de')) throw new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) });
    if (url.includes('private.coffee')) return { ok: false, status: 429, text: async () => 'rate limited' };
    return { ok: true, status: 200, text: async () => JSON.stringify(OVERPASS) };
  };
  const recs = await osm.search({ center: { lat: 35.7448, lng: -78.5655 }, radiusMi: 10 }, flaky);
  assert.deepEqual(tried.slice(0, 3), ['overpass-api.de', 'overpass.private.coffee', 'overpass.kumi.systems']);
  assert.equal(recs.length, 4);
  assert.equal(recs.server, 'overpass.kumi.systems');
  assert.match(recs.notes[0], /overpass-api\.de ECONNRESET: read ECONNRESET; overpass\.private\.coffee HTTP 429/);
  const dead = async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) }); };
  await assert.rejects(osm.search({ center: { lat: 35.7, lng: -78.6 }, radiusMi: 5 }, dead), /all OpenStreetMap servers failed — overpass-api\.de ENOTFOUND/);
  const pings = await osm.ping(flaky);
  assert.deepEqual(pings.map((p) => p.ok), [false, false, true, true]);
});

test('Google Places: drops place types the new API rejects and retries', async () => {
  const gp = await import('../src/providers/googlePlaces.js');
  gp.unsupportedTypes.clear();
  const bodies = [];
  const fake = async (url, opts) => {
    const body = JSON.parse(opts.body);
    bodies.push(body);
    if (url.endsWith(':searchNearby') && body.includedTypes.includes('general_contractor'))
      return { ok: false, status: 400, text: async () => JSON.stringify({ error: { code: 400, message: 'Unsupported types: general_contractor.', status: 'INVALID_ARGUMENT' } }) };
    return { ok: true, status: 200, json: async () => PLACES, text: async () => JSON.stringify(PLACES) };
  };
  const recs = await gp.search({ center: { lat: 35.7448, lng: -78.5655 }, radiusMi: 15, industries: ['construction', 'automotive'] }, fake);
  assert.equal(bodies.length, 2, 'one rejected call, one retry');
  assert.ok(!bodies[1].includedTypes.includes('general_contractor'));
  assert.ok(bodies[1].includedTypes.includes('plumber'));
  assert.equal(recs.requests, 1, 'only the successful call is billed');
  assert.match(recs.notes[0], /skipped unsupported place types general_contractor/);
  // Learned: the next search doesn't send it at all.
  bodies.length = 0;
  await gp.search({ center: { lat: 35.7448, lng: -78.5655 }, radiusMi: 15, industries: ['construction'] }, fake);
  assert.equal(bodies.length, 1);
  // A different 400 is still reported, not swallowed.
  const broken = async () => ({ ok: false, status: 400, text: async () => '{"error":{"message":"API key not valid"}}' });
  await assert.rejects(gp.search({ center: { lat: 35.7, lng: -78.6 }, radiusMi: 5, industries: ['legal'] }, broken), /API key not valid/);
});
