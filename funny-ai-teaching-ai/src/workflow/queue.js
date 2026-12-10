import { now } from '../db.js';
import { log } from '../lib/log.js';
import { randomId } from '../lib/crypto.js';

/**
 * Persistent job queue with idempotency keys, exponential backoff and a dead-letter state.
 * Enqueueing the same idempotency key twice returns the existing job instead of creating a duplicate.
 */
export function jobQueue(db, { baseDelayMs = 30_000, maxDelayMs = 30 * 60_000 } = {}) {
  const owner = `worker-${process.pid}-${randomId(4)}`;
  return {
    owner,
    enqueue({ key, kind, episodeId = null, runAfter = new Date(), maxAttempts = 3 }) {
      const existing = db.get('SELECT * FROM jobs WHERE idempotency_key = ?', key);
      if (existing) return { job: existing, created: false };
      db.run('INSERT INTO jobs(idempotency_key, kind, episode_id, status, max_attempts, run_after, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        key, kind, episodeId, 'queued', maxAttempts, runAfter.toISOString(), now(), now());
      return { job: db.get('SELECT * FROM jobs WHERE idempotency_key = ?', key), created: true };
    },
    /** Atomically claim the next due job. */
    claim(at = new Date()) {
      return db.tx(() => {
        const job = db.get("SELECT * FROM jobs WHERE status = 'queued' AND run_after <= ? ORDER BY run_after LIMIT 1", at.toISOString());
        if (!job) return null;
        db.run("UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'queued'", now(), job.id);
        return db.get('SELECT * FROM jobs WHERE id = ?', job.id);
      });
    },
    complete(id, result = null) {
      db.run("UPDATE jobs SET status = 'done', result = ?, last_error = '', updated_at = ? WHERE id = ?", JSON.stringify(result), now(), id);
    },
    fail(id, error, { retryable = true, at = new Date() } = {}) {
      const job = db.get('SELECT * FROM jobs WHERE id = ?', id);
      const msg = String(error?.message || error).slice(0, 2000);
      if (!retryable || job.attempts >= job.max_attempts) {
        db.run("UPDATE jobs SET status = 'dead', last_error = ?, updated_at = ? WHERE id = ?", msg, now(), id);
        log('error', 'job dead-lettered', { id, kind: job.kind, episode: job.episode_id, error: msg });
        return 'dead';
      }
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** (job.attempts - 1));
      db.run("UPDATE jobs SET status = 'queued', last_error = ?, run_after = ?, updated_at = ? WHERE id = ?",
        msg, new Date(at.getTime() + delay).toISOString(), now(), id);
      return 'retry';
    },
    /** Jobs left 'running' by a crashed worker go back to the queue. */
    recoverStale(olderThanMs = 30 * 60_000) {
      const cutoff = new Date(Date.now() - olderThanMs).toISOString();
      return db.run("UPDATE jobs SET status = 'queued', updated_at = ? WHERE status = 'running' AND updated_at < ?", now(), cutoff).changes;
    },
    retryDead(id) {
      db.run("UPDATE jobs SET status = 'queued', attempts = 0, run_after = ?, updated_at = ? WHERE id = ? AND status = 'dead'", now(), now(), id);
    },
    stats: () => db.all('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status'),
    dead: () => db.all("SELECT * FROM jobs WHERE status = 'dead' ORDER BY updated_at DESC LIMIT 50")
  };
}

/** Lease lock in the database: one holder at a time, expires if the holder dies. */
export function withLock(db, name, owner, ttlMs, fn) {
  const t = Date.now();
  const got = db.tx(() => {
    const row = db.get('SELECT * FROM locks WHERE name = ?', name);
    if (row && row.expires_at > t && row.owner !== owner) return false;
    db.run('INSERT INTO locks(name, owner, expires_at) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at', name, owner, t + ttlMs);
    return true;
  });
  if (!got) return { locked: false };
  const release = () => db.run('DELETE FROM locks WHERE name = ? AND owner = ?', name, owner);
  let result;
  try { result = fn(); } catch (e) { release(); throw e; }
  if (result && typeof result.then === 'function') return result.then((v) => { release(); return { locked: true, value: v }; }, (e) => { release(); throw e; });
  release();
  return { locked: true, value: result };
}
