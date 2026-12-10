import crypto from 'node:crypto';
import { hashPassword, verifyPassword } from './lib/crypto.js';
import { audit } from './lib/log.js';
import { now } from './db.js';

export const ROLES = { viewer: 1, editor: 2, admin: 3 };

/** Administrator authentication with signed session cookies and role-based access control. */
export function auth(db, cfg) {
  const secret = cfg.auth.sessionSecret || (cfg.env === 'production' ? null : 'dev-session-secret-not-for-production');
  if (!secret) throw new Error('SESSION_SECRET is required in production');

  // Bootstrap the first administrator from the environment.
  if (cfg.auth.adminEmail && cfg.auth.adminPassword && !db.get('SELECT 1 AS x FROM users WHERE email = ?', cfg.auth.adminEmail.toLowerCase())) {
    db.run('INSERT INTO users(email, password_hash, role, created_at) VALUES (?,?,?,?)', cfg.auth.adminEmail.toLowerCase(), hashPassword(cfg.auth.adminPassword), 'admin', now());
  }

  const sign = (payload) => {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;
  };
  const unsign = (token) => {
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  };
  const cookieOf = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0])).fait_session;

  function tooMany(key) {
    const r = db.get('SELECT * FROM login_attempts WHERE key = ?', key);
    return r && Date.now() - r.window_start < 15 * 60_000 && r.count >= 5;
  }
  function noteFailure(key) {
    const r = db.get('SELECT * FROM login_attempts WHERE key = ?', key);
    if (!r || Date.now() - r.window_start > 15 * 60_000) db.run('INSERT INTO login_attempts(key, count, window_start) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start', key, Date.now());
    else db.run('UPDATE login_attempts SET count = count + 1 WHERE key = ?', key);
  }

  return {
    login(req, res, email, password) {
      const e = String(email || '').toLowerCase().trim();
      const key = `${req.ip}|${e}`;
      if (tooMany(key)) return { ok: false, status: 429, error: 'Too many attempts. Try again in 15 minutes.' };
      const u = db.get('SELECT * FROM users WHERE email = ?', e);
      if (!u || !verifyPassword(password || '', u.password_hash)) {
        noteFailure(key);
        audit(db, e || 'unknown', 'login.failed', '', { ip: req.ip });
        return { ok: false, status: 401, error: 'Wrong email or password.' };
      }
      db.run('DELETE FROM login_attempts WHERE key = ?', key);
      const token = sign({ uid: u.id, role: u.role, email: u.email, exp: Date.now() + cfg.auth.sessionHours * 3600_000 });
      res.setHeader('Set-Cookie', `fait_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${cfg.auth.sessionHours * 3600}${cfg.env === 'production' ? '; Secure' : ''}`);
      audit(db, u.email, 'login.ok', '', { ip: req.ip });
      return { ok: true, user: { email: u.email, role: u.role } };
    },
    logout(res) { res.setHeader('Set-Cookie', 'fait_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); },
    user(req) { return unsign(cookieOf(req)); },
    /** Middleware: require a role, and a custom header on state-changing requests (CSRF defence). */
    require(role) {
      return (req, res, next) => {
        const u = unsign(cookieOf(req));
        if (!u) return res.status(401).json({ error: 'Sign in required' });
        if (ROLES[u.role] < ROLES[role]) return res.status(403).json({ error: `Needs the ${role} role` });
        if (!['GET', 'HEAD'].includes(req.method) && req.get('x-fait-request') !== '1') return res.status(403).json({ error: 'Missing request header' });
        req.user = u;
        next();
      };
    },
    addUser(email, password, role) {
      if (!ROLES[role]) throw new Error('Unknown role');
      db.run('INSERT INTO users(email, password_hash, role, created_at) VALUES (?,?,?,?)', email.toLowerCase(), hashPassword(password), role, now());
    }
  };
}
