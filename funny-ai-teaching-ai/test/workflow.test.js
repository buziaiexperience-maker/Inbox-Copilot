import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testFactory } from './helpers.js';
import { BudgetExceededError } from '../src/cost.js';
import { zonedParts, zonedDate } from '../src/lib/time.js';

const realCall = (f) => f.llm.call.bind(f.llm);
const firstReserve = (f) => { f.orchestrator.ensureReserve(); return f.db.get('SELECT * FROM episodes ORDER BY id LIMIT 1'); };
const due = (f) => f.db.run("UPDATE jobs SET run_after = '2000-01-01T00:00:00.000Z' WHERE status = 'queued'");

test('a budget stop pauses work for an hour without using an attempt or failing the episode', async () => {
  const f = testFactory();
  try {
    const ep = firstReserve(f);
    f.llm.call = async () => { throw new BudgetExceededError('Daily budget reached ($5.00 of $5)'); };
    const r = await f.orchestrator.tick({ maxJobs: 1 });
    assert.equal(r[0].outcome, 'budget_wait');
    const job = f.db.get('SELECT * FROM jobs WHERE episode_id = ?', ep.id);
    assert.equal(job.status, 'queued'); assert.equal(job.attempts, 0);
    assert.ok(new Date(job.run_after) > new Date(Date.now() + 50 * 60_000));
    assert.equal(f.orchestrator.get(ep.id).state, 'IDEA');
  } finally { f.cleanup(); }
});

test('provider outage: retries with backoff, then FAILED; after recovery, retry resumes from the last good state', async () => {
  const f = testFactory({ env: { MAX_STAGE_ATTEMPTS: '2' } });
  try {
    const ep = firstReserve(f);
    const ok = realCall(f);
    f.llm.call = async () => { throw new Error('anthropic: 529 overloaded'); };
    const r1 = await f.orchestrator.tick({ maxJobs: 1 });
    assert.equal(r1[0].outcome, 'retry');
    assert.equal(f.orchestrator.get(ep.id).state, 'IDEA');
    due(f);
    const r2 = await f.orchestrator.tick({ maxJobs: 1 });
    assert.equal(r2[0].outcome, 'dead');
    assert.equal(f.orchestrator.get(ep.id).state, 'FAILED');
    f.llm.call = ok; // provider recovers
    f.orchestrator.retry(ep.id, 'admin@test');
    assert.equal(f.orchestrator.get(ep.id).state, 'IDEA');
    await f.orchestrator.runStage(ep.id);
    assert.equal(f.orchestrator.get(ep.id).state, 'RESEARCHED');
  } finally { f.cleanup(); }
});

test('pause stops creative work; manual mode enqueues nothing', async () => {
  const f = testFactory();
  try {
    const ep = firstReserve(f);
    f.db.setSetting('paused', true);
    assert.deepEqual(await f.orchestrator.tick(), []);
    f.db.setSetting('paused', false);
    f.db.setSetting('mode', 'manual');
    assert.deepEqual(await f.orchestrator.tick(), []);
    assert.equal(f.orchestrator.get(ep.id).state, 'IDEA');
  } finally { f.cleanup(); }
});

test('a dated episode that is not ready 3 hours before its slot is swapped for a ready reserve episode', () => {
  const f = testFactory();
  try {
    const tz = f.cfg.timezone;
    const soon = new Date(Date.now() + 60 * 60_000);
    const p = zonedParts(soon, tz);
    f.cfg.scheduler.publishAt = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
    const date = zonedDate(soon, tz);
    f.orchestrator.ensureReserve();
    const [reserve, late] = f.db.all('SELECT id FROM episodes ORDER BY id LIMIT 2');
    f.db.run("UPDATE episodes SET state = 'QA_PASSED' WHERE id = ?", reserve.id);
    f.db.run("UPDATE episodes SET state = 'SCRIPTED', evergreen = 0, publish_date = ? WHERE id = ?", date, late.id);
    const swaps = f.orchestrator.fillGaps(3);
    assert.deepEqual(swaps, [{ date, reserve: reserve.id, replaced: late.id }]);
    assert.equal(f.orchestrator.get(reserve.id).publish_date, date);
    assert.equal(f.orchestrator.get(late.id).publish_date, null);
    assert.deepEqual(f.orchestrator.fillGaps(3), [], 'idempotent');
  } finally { f.cleanup(); }
});

test('the reserve is topped up to the buffer size and never duplicates a topic', () => {
  const f = testFactory();
  try {
    const n = f.orchestrator.ensureReserve();
    assert.equal(n, f.cfg.scheduler.bufferDays);
    assert.equal(f.orchestrator.ensureReserve(), 0);
    const topics = f.db.all('SELECT topic FROM episodes').map((r) => r.topic);
    assert.equal(new Set(topics).size, topics.length);
  } finally { f.cleanup(); }
});

test('planning never schedules the same topic twice, even if the model repeats an opportunity', async () => {
  const f = testFactory();
  try {
    await f.orchestrator.research();
    const real = realCall(f);
    // A model that keeps returning the first opportunity for every date.
    f.llm.call = async (spec) => {
      const out = await real(spec);
      if (spec.agent === 'editorial_planning') out.data.episodes = out.data.episodes.map(() => ({ ...out.data.episodes[0] }));
      return out;
    };
    const r = await f.orchestrator.planCalendar();
    assert.equal(r.planned, 1);
    f.llm.call = real;
    for (let i = 0; i < 5; i++) await f.orchestrator.planCalendar();
    f.orchestrator.ensureReserve();
    const topics = f.db.all('SELECT lower(topic) AS t FROM episodes').map((x) => x.t);
    assert.equal(new Set(topics).size, topics.length, `duplicates: ${topics}`);
  } finally { f.cleanup(); }
});
