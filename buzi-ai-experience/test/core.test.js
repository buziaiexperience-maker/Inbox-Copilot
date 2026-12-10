import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { allowed, PIPELINE } from '../src/workflow/states.js';
import { jobQueue, withLock } from '../src/workflow/queue.js';
import { zonedTimeToUtc, nextRunAt, zonedParts, zonedDate } from '../src/lib/time.js';
import { costService, llmCost, BudgetExceededError } from '../src/cost.js';
import { encrypt, decrypt, hashPassword, verifyPassword, credentialStore } from '../src/lib/crypto.js';
import { redact } from '../src/lib/log.js';
import { loadConfig } from '../src/config.js';
import { dueSlots } from '../src/scheduler.js';

process.env.LOG_SILENT = '1';
const NY = 'America/New_York';

test('state machine: forward one step, rewinds only before publishing, terminal states are terminal', () => {
  for (let i = 0; i < PIPELINE.length - 1; i++) assert.ok(allowed(PIPELINE[i], PIPELINE[i + 1]), PIPELINE[i]);
  assert.ok(!allowed('IDEA', 'SCRIPTED'), 'no skipping');
  assert.ok(!allowed('RENDERED', 'PUBLISHED'), 'no publishing without QA and approval');
  assert.ok(!allowed('QA_PASSED', 'SCHEDULED'), 'approval cannot be skipped');
  assert.ok(allowed('RENDERED', 'RESEARCHED'), 'regenerate before publishing');
  assert.ok(!allowed('PUBLISHED', 'RESEARCHED'), 'no rewinding after publishing');
  assert.ok(!allowed('PUBLISHED', 'CANCELLED'));
  assert.ok(allowed('FAILED', 'APPROVED') && !allowed('FAILED', 'PUBLISHED'));
  assert.ok(!allowed('CANCELLED', 'IDEA'));
});

test('job queue: idempotent keys, exponential backoff, dead letter, stale recovery', () => {
  const db = openDb(':memory:');
  const q = jobQueue(db, { baseDelayMs: 1000 });
  const a = q.enqueue({ key: 'k1', kind: 'stage', maxAttempts: 3 });
  const b = q.enqueue({ key: 'k1', kind: 'stage' });
  assert.equal(a.created, true); assert.equal(b.created, false); assert.equal(a.job.id, b.job.id);
  const t0 = new Date();
  let j = q.claim(t0);
  assert.equal(q.claim(t0), null, 'a running job is not claimed twice');
  assert.equal(q.fail(j.id, new Error('boom'), { at: t0 }), 'retry');
  let row = db.get('SELECT * FROM jobs WHERE id = ?', j.id);
  assert.equal(new Date(row.run_after) - t0, 1000);
  assert.equal(q.claim(t0), null, 'not due yet');
  j = q.claim(new Date(t0.getTime() + 1000));
  q.fail(j.id, new Error('boom'), { at: t0 });
  row = db.get('SELECT * FROM jobs WHERE id = ?', j.id);
  assert.equal(new Date(row.run_after) - t0, 2000, 'doubles');
  j = q.claim(new Date(t0.getTime() + 5000));
  assert.equal(q.fail(j.id, new Error('boom')), 'dead');
  assert.equal(q.dead().length, 1);
  q.retryDead(j.id);
  assert.equal(db.get('SELECT status FROM jobs WHERE id = ?', j.id).status, 'queued');
  q.enqueue({ key: 'k2', kind: 'stage' });
  const k2 = q.claim(new Date(Date.now() + 10_000));
  db.run("UPDATE jobs SET updated_at = '2000-01-01T00:00:00Z' WHERE id = ?", k2.id);
  assert.equal(q.recoverStale(), 1);
});

test('lease locks: one holder at a time, expire when the holder dies', () => {
  const db = openDb(':memory:');
  let inner;
  const r = withLock(db, 'x', 'A', 60_000, () => { inner = withLock(db, 'x', 'B', 60_000, () => 1); return 2; });
  assert.deepEqual(r, { locked: true, value: 2 });
  assert.equal(inner.locked, false);
  db.run("INSERT INTO locks(name, owner, expires_at) VALUES ('y', 'dead', ?)", Date.now() - 1);
  assert.equal(withLock(db, 'y', 'B', 1000, () => 3).value, 3);
});

test('timezone: America/New_York wall times across both DST changes', () => {
  assert.equal(zonedTimeToUtc('2026-01-15', '12:00', NY).toISOString(), '2026-01-15T17:00:00.000Z'); // EST
  assert.equal(zonedTimeToUtc('2026-07-15', '12:00', NY).toISOString(), '2026-07-15T16:00:00.000Z'); // EDT
  // Spring forward 2026-03-08: 02:30 does not exist -> moves to 03:30 EDT.
  assert.equal(zonedTimeToUtc('2026-03-08', '02:30', NY).toISOString(), '2026-03-08T07:30:00.000Z');
  assert.equal(zonedTimeToUtc('2026-03-08', '12:00', NY).toISOString(), '2026-03-08T16:00:00.000Z');
  // Fall back 2026-11-01: 01:30 happens twice -> first occurrence (EDT).
  assert.equal(zonedTimeToUtc('2026-11-01', '01:30', NY).toISOString(), '2026-11-01T05:30:00.000Z');
  assert.equal(zonedTimeToUtc('2026-11-01', '12:00', NY).toISOString(), '2026-11-01T17:00:00.000Z');
  // 23:30 NY is already the next day in UTC.
  assert.equal(zonedDate(new Date('2026-07-16T03:30:00Z'), NY), '2026-07-15');
  const n = nextRunAt(new Date('2026-03-07T18:00:00Z'), '12:00', NY);
  assert.equal(n.toISOString(), '2026-03-08T16:00:00.000Z');
  const mon = nextRunAt(new Date('2026-12-10T12:00:00Z'), '07:00', NY, 1);
  assert.equal(zonedParts(mon, NY).weekday, 1);
});

test('scheduler: each slot runs once and late slots inside 6h still run', () => {
  const cfg = loadConfig({ SCHEDULE_RESEARCH: '06:00', SCHEDULE_PRODUCE: '07:00' });
  const at = new Date('2026-07-15T11:30:00Z'); // 07:30 EDT
  const due = dueSlots(cfg, {}, at).map((d) => d.job.name);
  assert.ok(due.includes('research') && due.includes('daily_summary'));
  const last = Object.fromEntries(dueSlots(cfg, {}, at).map((d) => [d.job.name, d.slot.toISOString()]));
  assert.equal(dueSlots(cfg, last, at).length, 0, 'not again');
  assert.equal(dueSlots(cfg, {}, new Date('2026-07-15T23:00:00Z')).filter((d) => d.job.name === 'research').length, 0, 'too late (over 6h)');
});

test('cost governance: hard daily, monthly and per-video limits are checked before spending', () => {
  const db = openDb(':memory:');
  const costs = costService(db, loadConfig({ BUDGET_DAILY_USD: '1', BUDGET_MONTHLY_USD: '2', BUDGET_PER_VIDEO_USD: '0.5' }));
  costs.assertCanSpend(0.4, 'EP1');
  costs.record({ episodeId: 'EP1', agent: 'scriptwriting', provider: 'anthropic', model: 'claude-opus-5-5', operation: 'messages', usd: 0.4 });
  assert.throws(() => costs.assertCanSpend(0.2, 'EP1'), BudgetExceededError, 'per video');
  costs.assertCanSpend(0.2, 'EP2');
  costs.record({ episodeId: 'EP2', agent: 'x', provider: 'anthropic', operation: 'messages', usd: 0.55 });
  assert.throws(() => costs.assertCanSpend(0.1), /Daily budget/);
  db.setSetting('budget', { dailyUsd: 10 });
  costs.record({ agent: 'x', provider: 'anthropic', operation: 'm', usd: 1.1 });
  assert.throws(() => costs.assertCanSpend(0.1), /Monthly budget/);
  assert.equal(llmCost('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e6 }), 24);
  assert.ok(Math.abs(llmCost('claude-haiku-5-5', { input_tokens: 1e6, output_tokens: 0, server_tool_use: { web_search_requests: 2 } }) - 0.12) < 1e-9);
});

test('secrets: AES-GCM round trip, tamper detection, scrypt passwords, log redaction', () => {
  const key = 'k'.repeat(40);
  const c = encrypt('refresh-token-123', key);
  assert.ok(!c.includes('refresh-token'));
  assert.equal(decrypt(c, key), 'refresh-token-123');
  const bad = c.slice(0, -4) + 'AAAA';
  assert.throws(() => decrypt(bad, key));
  assert.throws(() => encrypt('x', 'short'), /DATA_ENCRYPTION_KEY/);
  const h = hashPassword('pw-123456');
  assert.ok(verifyPassword('pw-123456', h) && !verifyPassword('nope', h));
  assert.deepEqual(redact({ access_token: 'a', nested: { clientSecret: 'b', ok: 1 } }), { access_token: '[redacted]', nested: { clientSecret: '[redacted]', ok: 1 } });
  const db = openDb(':memory:');
  const store = credentialStore(db, key);
  store.set('youtube_oauth', { refresh_token: 'r1' });
  assert.ok(!db.get('SELECT ciphertext FROM credentials').ciphertext.includes('r1'));
  assert.equal(store.get('youtube_oauth').refresh_token, 'r1');
});
