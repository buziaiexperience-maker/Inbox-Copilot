import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-rev-'));
process.env.DEMO = '0';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.SCHEDULER = '0';
process.env.WEBSITE_AUDIT = '0';
process.env.OSM_ENABLED = '0';
process.env.EMAIL_VERIFY = '0';
delete process.env.ANTHROPIC_API_KEY;

const { openDb, one, all, run, insert, getSettings, saveSetting } = await import('../src/db.js');
openDb(':memory:');
const R = await import('../src/revenue.js');
const { ensureAdmin, ensureDefaults } = await import('../src/seed.js');
const { ingestRecord, processLead } = await import('../src/discovery.js');
const { moveStage, applyEvent } = await import('../src/pipeline.js');
const { rescoreLead } = await import('../src/scoring.js');
const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/security.js');

ensureAdmin(); ensureDefaults();
const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const login = async (email, password) => (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie').split(';')[0];
const post = (p, body, cookie) => fetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });

const KEYS = Object.keys(getSettings().scoring.weights);
let n = 0;
/** A closed (or open) lead with a qualification snapshot built from the given factor values. */
function synthLead({ factors, stage, value = 5000, source = 'osm', costSource }) {
  const bid = insert('businesses', { name: `Biz ${++n}`, norm_name: `biz${n}`, industry: n % 2 ? 'healthcare' : 'construction', lat: 35.7, lng: -78.6, zip: '27610' });
  const W = getSettings().scoring.weights;
  const score = Math.round(KEYS.reduce((s, k) => s + W[k] * (factors[k] ?? 0), 0));
  const lid = insert('leads', { business_id: bid, stage, value: stage === 'won' ? value : 0, source, score, closed_at: ['won', 'lost'].includes(stage) ? new Date().toISOString() : null,
    lost_reason_code: stage === 'lost' ? 'price' : null, lost_reason: stage === 'lost' ? 'Price or budget' : null });
  insert('score_snapshots', { lead_id: lid, event: 'qualified', score, class: 'cold', factors });
  R.recordStageChange(lid, null, 'new');
  R.recordStageChange(lid, 'new', 'qualified');
  if (stage === 'won' || stage === 'lost') { R.recordStageChange(lid, 'qualified', 'outreach'); R.recordStageChange(lid, 'outreach', stage); }
  if (costSource) insert('costs', { category: 'data_provider', source: costSource, amount: 10 });
  return lid;
}

test('accuracy (AUC): 1 when wins always outscore losses, 0.5 for ties, null without both outcomes', () => {
  assert.equal(R.auc([{ s: 90, y: 1 }, { s: 20, y: 0 }]), 1);
  assert.equal(R.auc([{ s: 50, y: 1 }, { s: 50, y: 0 }]), 0.5);
  assert.equal(R.auc([{ s: 10, y: 1 }, { s: 90, y: 0 }]), 0);
  assert.equal(R.auc([{ s: 10, y: 1 }]), null);
});

test('lost deals need a standard reason; free text maps to "other"', async () => {
  const r = ingestRecord({ name: 'Lost Co', lat: 35.74, lng: -78.56, zip: '27610', source: 'test' });
  assert.throws(() => moveStage(r.leadId, 'lost', {}), /lost reason is required/);
  moveStage(r.leadId, 'lost', { reasonCode: 'competitor', reason: 'national chain' });
  let l = one('SELECT * FROM leads WHERE id = ?', r.leadId);
  assert.equal(l.lost_reason_code, 'competitor');
  assert.equal(l.lost_reason, 'Chose a competitor: national chain');
  const r2 = ingestRecord({ name: 'Old Way LLC', lat: 35.75, lng: -78.57, zip: '27610', source: 'test' });
  moveStage(r2.leadId, 'lost', { reason: 'they moved away' });
  l = one('SELECT * FROM leads WHERE id = ?', r2.leadId);
  assert.equal(l.lost_reason_code, 'other');
});

test('stage moves are recorded, and the score is frozen at qualification', async () => {
  const r = ingestRecord({ name: 'Snap Dental', lat: 35.74, lng: -78.56, zip: '27610', naics: '621210', address: '1 Main', phone: '919-555-0101', source: 'test', signals: [{ type: 'hiring', source: 'test' }] });
  await processLead(r.leadId, { audit: false });
  applyEvent(r.leadId, 'qualified', { actor: 'test' });
  const snap = one(`SELECT * FROM score_snapshots WHERE lead_id = ? AND event = 'qualified'`, r.leadId);
  assert.ok(snap, 'snapshot at qualification');
  const hist = all('SELECT from_stage, to_stage, auto FROM stage_history WHERE lead_id = ? ORDER BY id', r.leadId).map((h) => h.to_stage);
  assert.equal(hist[0], 'new');
  assert.ok(hist.includes('qualified'));
  // Later engagement raises today's score but not the frozen snapshot.
  const b = one('SELECT business_id FROM leads WHERE id = ?', r.leadId).business_id;
  insert('signals', { business_id: b, type: 'consultation_request', category: 'verified_intent', title: 'Consult', source: 'test', observed_at: new Date().toISOString(), confidence: 0.95, verification: 'verified' });
  rescoreLead(r.leadId);
  assert.ok(one('SELECT score FROM leads WHERE id = ?', r.leadId).score > snap.score);
  assert.equal(one(`SELECT score FROM score_snapshots WHERE id = ?`, snap.id).score, snap.score);
  moveStage(r.leadId, 'proposal', { actor: 'test' });
  assert.equal(one('SELECT to_stage, auto FROM stage_history WHERE lead_id = ? ORDER BY id DESC LIMIT 1', r.leadId).to_stage, 'proposal');
});

test('calibration: insufficient, then good when high scores win, then inverted when they lose', () => {
  run('DELETE FROM leads'); run('DELETE FROM businesses');
  assert.equal(R.calibration().status, 'insufficient');
  // High intent → won, low intent → lost
  for (let i = 0; i < 30; i++) {
    const hi = i % 2 === 0;
    synthLead({ factors: { icpFit: 0.8, proximity: 0.8, industry: 1, intent: hi ? 0.9 : 0.05, engagement: 0, needs: 0.5, urgency: hi ? 0.6 : 0.1, contactability: 0.7, reliability: 0.5, historical: 0.5 }, stage: hi ? 'won' : 'lost' });
  }
  const good = R.calibration({ bands: 'class' });
  assert.equal(good.status, 'good');
  assert.equal(good.auc, 1);
  // Flip the outcomes: high scores now lose → bands out of order.
  run(`UPDATE leads SET stage = CASE stage WHEN 'won' THEN 'lost' ELSE 'won' END`);
  const bad = R.calibration({ bands: 'class' });
  assert.ok(['inverted', 'weak'].includes(bad.status), bad.status);
  assert.equal(bad.auc, 0);
});

test('attribution: revenue, win rate and tagged cost per won deal by source', () => {
  run('DELETE FROM leads'); run('DELETE FROM businesses'); run('DELETE FROM costs');
  const f = { icpFit: 0.5 };
  synthLead({ factors: f, stage: 'won', value: 4000, source: 'google_places', costSource: 'google_places' });
  synthLead({ factors: f, stage: 'won', value: 6000, source: 'google_places', costSource: 'google_places' });
  synthLead({ factors: f, stage: 'lost', source: 'google_places' });
  synthLead({ factors: f, stage: 'qualified', source: 'osm' });
  const a = R.attribution({ dimension: 'source' });
  const g = a.rows.find((r) => r.key === 'google_places');
  assert.equal(g.won, 2); assert.equal(g.lost, 1); assert.equal(g.revenue, 10000); assert.equal(g.winRate, 66.7);
  assert.equal(g.cost, 20); assert.equal(g.costPerWon, 10);
  assert.equal(a.rows.find((r) => r.key === 'osm').cost, null, 'untagged costs are not guessed per group');
  assert.equal(a.totals.revenue, 10000);
  assert.throws(() => R.attribution({ dimension: 'nope' }), /Unknown dimension/);
});

test('lost reasons: counts and a recommendation when one reason dominates', () => {
  run('DELETE FROM leads'); run('DELETE FROM businesses');
  for (let i = 0; i < 6; i++) synthLead({ factors: {}, stage: 'lost' });
  run(`UPDATE leads SET lost_reason_code = 'bad_fit' WHERE id IN (SELECT id FROM leads LIMIT 4)`);
  const lr = R.lostReasons();
  assert.equal(lr.total, 6);
  assert.equal(lr.byReason[0].code, 'bad_fit');
  assert.match(lr.recommendation, /tighten the ICP/);
});

test('stage flow finds the stage where deals drop off', () => {
  run('DELETE FROM leads'); run('DELETE FROM businesses');
  for (let i = 0; i < 10; i++) synthLead({ factors: {}, stage: i < 2 ? 'won' : 'qualified' });
  const f = R.stageFlow();
  const q = f.stages.find((s) => s.stage === 'qualified');
  assert.equal(q.entered, 10); assert.equal(q.advanceRate, 20); assert.equal(q.current, 8);
  assert.equal(f.bottleneck.stage, 'qualified');
});

test('learned model: finds the factor that drives wins and beats weights that ignore it', async () => {
  run('DELETE FROM leads'); run('DELETE FROM businesses');
  // Current weights barely value intent; outcomes depend almost entirely on intent.
  const W0 = { icpFit: 30, proximity: 20, industry: 20, needs: 10, intent: 2, engagement: 2, urgency: 2, contactability: 6, reliability: 4, historical: 4 };
  saveSetting('scoring', { ...getSettings().scoring, weights: W0 });
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 240; i++) {
    const intent = rnd();
    const factors = Object.fromEntries(KEYS.map((k) => [k, k === 'intent' ? intent : rnd()]));
    synthLead({ factors, stage: intent + (rnd() - 0.5) * 0.3 > 0.55 ? 'won' : 'lost' });
  }
  await assert.rejects(async () => R.trainModel({ demo: '', minClosed: 1000 }), /Needs 1000 closed deals/);
  const m = R.trainModel({ demo: '', minClosed: 200 });
  const top = Object.entries(m.weights).sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(top, 'intent');
  assert.equal(Object.values(m.weights).reduce((a, b) => a + b, 0), 100);
  assert.ok(m.learnedAuc > m.currentAuc, `${m.learnedAuc} > ${m.currentAuc}`);
  assert.equal(m.recommend, true);

  // Applying requires admin; it replaces the weights and is audit-logged.
  insert('users', { email: 'mgr@t.test', role: 'manager', pw_hash: hashPassword('managerpass1') });
  const mc = await login('mgr@t.test', 'managerpass1');
  assert.equal((await post('/api/revenue/model/apply', {}, mc)).status, 403);
  const ac = await login(one(`SELECT email FROM users WHERE role = 'admin'`).email, 'adminpass123');
  const res = await post('/api/revenue/model/apply', {}, ac);
  assert.equal(res.status, 200);
  assert.deepEqual(getSettings().scoring.weights, m.weights);
  assert.ok(one(`SELECT 1 FROM audit_log WHERE action = 'scoring.weights_from_model'`));
});

test('older databases: stage history is backfilled from the activity log', () => {
  run('DELETE FROM stage_history');
  const r = ingestRecord({ name: 'Legacy Inc', lat: 35.7, lng: -78.6, zip: '27610', source: 'test' });
  run('DELETE FROM stage_history');
  insert('activities', { lead_id: r.leadId, type: 'stage_change', detail: 'Newly discovered → Qualified prospect (auto: qualified)', actor: 'system', at: new Date().toISOString() });
  insert('activities', { lead_id: r.leadId, type: 'stage_change', detail: 'Qualified prospect → Closed won (manual)', actor: 'a@b.c', at: new Date().toISOString() });
  assert.ok(R.backfillStageHistory() >= 3);
  assert.deepEqual(all('SELECT to_stage FROM stage_history WHERE lead_id = ? ORDER BY id', r.leadId).map((h) => h.to_stage), ['new', 'qualified', 'won']);
  assert.equal(R.backfillStageHistory(), 0, 'runs once');
});
