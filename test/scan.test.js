import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOCK = '1';
delete process.env.ANTHROPIC_API_KEY;
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-'));

const { runScan } = await import('../src/scan.js');
const { store } = await import('../src/store.js');
const { triageEmail, loadProfile } = await import('../src/triage.js');

test('demo scan sorts the sample inbox into every category', async () => {
  const r = await runScan();
  assert.equal(r.found, 8);
  assert.equal(r.queued, 6);
  assert.equal(store.listItems('pending').length, 6);
  assert.equal(store.listItems('flagged').length, 1);
  const cats = new Set(store.listItems().map((i) => i.triage.category));
  for (const c of ['paid_ugc', 'product_only', 'affiliate', 'platform_signup', 'rate_inquiry', 'suspicious']) assert.ok(cats.has(c), c);
});

test('demo scans replay the full inbox for every visitor', async () => {
  const r = await runScan();
  assert.equal(r.found, 8);
  assert.equal(store.listItems('pending').length, 6);
});

test('drafts are signed and never quote below the cheapest rate', () => {
  const p = loadProfile();
  for (const item of store.listItems('pending')) {
    assert.ok(item.draft.endsWith(p.signature), item.id);
    for (const m of item.draft.matchAll(/\$(\d+)/g)) assert.ok(Number(m[1]) >= p.rates.instagram_story.price, item.draft);
  }
});

test('scams get no reply; prompt injection is flagged, not obeyed', () => {
  for (const item of store.listItems('flagged')) assert.equal(item.draft, '');
  const inj = store.getItem('m8');
  assert.ok(inj.triage.flags.some((f) => /instructions/i.test(f)));
  assert.doesNotMatch(inj.draft, /free|password|login/i);
});

test('playground triage works without an API key', async () => {
  const t = await triageEmail({ from: 'Jo at Acme <jo@acme.example>', subject: 'Paid video?', body: 'We have $250 for one UGC video.', receivedAt: '' }, loadProfile());
  assert.equal(t.category, 'paid_ugc');
  assert.equal(t.brand, 'Acme');
});
