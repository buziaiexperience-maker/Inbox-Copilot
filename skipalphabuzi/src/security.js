// Field-level encryption for contact PII, password hashing, signed sessions, rate limits.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { one, run } from './db.js';

// --- AES-256-GCM for contact emails/phones at rest ---
let key;
function dataKey() {
  if (key) return key;
  if (config.dataKey) {
    const v = config.dataKey.trim();
    if (/^[0-9a-f]{64}$/i.test(v)) return (key = Buffer.from(v, 'hex'));
    const b64 = /^[A-Za-z0-9+/_-]+={0,2}$/.test(v) ? Buffer.from(v, 'base64') : null;
    if (b64?.length === 32) return (key = b64);
    // Any other value is treated as a passphrase (e.g. Render's "Generate" value): derive a 32-byte key.
    if (v.length < 24) throw new Error('DATA_ENCRYPTION_KEY is too short — use at least 24 characters (or Render\'s Generate button).');
    return (key = crypto.createHash('sha256').update(`skipalphabuzi:${v}`).digest());
  }
  // Development fallback: a key file next to the database (never commit it).
  const f = path.join(config.dataDir, '.data-key');
  fs.mkdirSync(config.dataDir, { recursive: true });
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return (key = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex'));
}
export function encrypt(text) {
  if (text == null || text === '') return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', dataKey(), iv);
  const out = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${out.toString('base64')}`;
}
export function decrypt(blob) {
  if (!blob) return null;
  const [v, iv, tag, data] = blob.split(':');
  if (v !== 'v1') return null;
  const d = crypto.createDecipheriv('aes-256-gcm', dataKey(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}
export const normEmail = (e) => String(e || '').trim().toLowerCase();
/** Keyed hash so suppression lookups work without storing plaintext emails. */
export const emailHash = (e) => crypto.createHmac('sha256', dataKey()).update(normEmail(e)).digest('hex');
export const isEmail = (e) => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(String(e || '').trim());
export const ROLE_MAILBOXES = ['info', 'contact', 'hello', 'office', 'admin', 'sales', 'support', 'team', 'frontdesk'];
export const isRoleAccount = (e) => ROLE_MAILBOXES.includes(normEmail(e).split('@')[0]);

// --- passwords (scrypt) ---
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt:${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [, salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'));
}

// --- signed session tokens (stateless, HMAC) ---
export function signSession(payload, ttlHours = 12) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlHours * 3600e3 })).toString('base64url');
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}
export function verifySession(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  return p.exp > Date.now() ? p : null;
}

// --- app secrets kept in the database ---
// Opt-out links and the suppression list must keep working when SESSION_SECRET or
// DATA_ENCRYPTION_KEY change, so they use their own secrets, generated once and stored server-side.
const secretCache = new Map();
export function appSecret(name) {
  if (secretCache.has(name)) return secretCache.get(name);
  let v = one('SELECT value FROM secrets WHERE key = ?', name)?.value;
  if (!v) {
    run('INSERT INTO secrets(key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING', name, crypto.randomBytes(32).toString('hex'));
    v = one('SELECT value FROM secrets WHERE key = ?', name).value;
  }
  secretCache.set(name, v);
  return v;
}
export const resetSecretCache = () => secretCache.clear();

// --- unsubscribe tokens (so links work without login and can't be forged) ---
export const unsubToken = (leadId, contactId) => crypto.createHmac('sha256', appSecret('unsubscribe')).update(`unsub:${leadId}:${contactId}`).digest('base64url').slice(0, 24);
// Links sent by earlier versions were signed with SESSION_SECRET; they stay valid while it is unchanged.
const legacyUnsubToken = (leadId, contactId) => crypto.createHmac('sha256', config.sessionSecret).update(`unsub:${leadId}:${contactId}`).digest('base64url').slice(0, 24);
const same = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const verifyUnsubToken = (leadId, contactId, token) => same(token, unsubToken(leadId, contactId)) || same(token, legacyUnsubToken(leadId, contactId));

/** Suppression key that does not depend on DATA_ENCRYPTION_KEY (see emailHash). */
export const stableEmailHash = (e) => crypto.createHmac('sha256', appSecret('suppression')).update(normEmail(e)).digest('hex');
/** Fingerprint of the current data key, to detect when it was changed. */
export const dataKeyFingerprint = () => crypto.createHmac('sha256', dataKey()).update('skipalphabuzi:key-check').digest('hex').slice(0, 32);

// --- rate limits stored in the database (shared across processes, survive restarts) ---
let pruneCounter = 0;
export function hitCount(bucket, windowMs) {
  return one('SELECT COUNT(*) n FROM rate_hits WHERE bucket = ? AND at > ?', bucket, Date.now() - windowMs).n;
}
export function recordHit(bucket) {
  run('INSERT INTO rate_hits(bucket, at) VALUES (?, ?)', bucket, Date.now());
  if (++pruneCounter % 500 === 0) run('DELETE FROM rate_hits WHERE at < ?', Date.now() - 86400e3);
}
export const clearHits = (bucket) => run('DELETE FROM rate_hits WHERE bucket = ?', bucket);
export function persistentRateLimiter({ name, windowMs, max, key = (req) => req.ip }) {
  return (req, res, next) => {
    const bucket = `${name}:${key(req)}`;
    if (hitCount(bucket, windowMs) >= max) {
      res.set('Retry-After', Math.ceil(windowMs / 1000));
      return res.status(429).json({ error: 'Too many requests — slow down and try again shortly.' });
    }
    recordHit(bucket);
    next();
  };
}
/** Bucket for per-account sign-in failures; keyed by a hash so addresses are not stored. */
export const accountBucket = (email) => `login-acct:${crypto.createHmac('sha256', appSecret('ratelimit')).update(normEmail(email)).digest('hex').slice(0, 32)}`;

// --- in-memory sliding-window rate limiter (per process; used for high-volume per-user API limits) ---
export function rateLimiter({ windowMs, max, key = (req) => req.ip }) {
  const hits = new Map();
  return (req, res, next) => {
    const k = key(req), t = Date.now();
    const list = (hits.get(k) || []).filter((x) => t - x < windowMs);
    if (list.length >= max) {
      res.set('Retry-After', Math.ceil(windowMs / 1000));
      return res.status(429).json({ error: 'Too many requests — slow down and try again shortly.' });
    }
    list.push(t); hits.set(k, list);
    if (hits.size > 10000) for (const [hk, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(hk);
    next();
  };
}
