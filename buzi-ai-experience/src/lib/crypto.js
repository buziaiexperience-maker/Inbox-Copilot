import crypto from 'node:crypto';

/** AES-256-GCM for OAuth tokens and other credentials stored in the database. */
function keyFrom(secret) {
  if (!secret || secret.length < 32) throw new Error('DATA_ENCRYPTION_KEY must be set (at least 32 characters) to store credentials');
  return crypto.createHash('sha256').update(secret).digest();
}

export function encrypt(plaintext, secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = Buffer.concat([c.update(String(plaintext), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join(':');
}

export function decrypt(token, secret) {
  const [v, iv, tag, body] = String(token).split(':');
  if (v !== 'v1') throw new Error('Unknown credential format');
  const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8');
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt:${salt.toString('base64')}:${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const [alg, salt, hash] = String(stored).split(':');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(String(password), Buffer.from(salt, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

export const sha256File = async (file) => {
  const fs = await import('node:fs');
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
};

export const randomId = (bytes = 16) => crypto.randomBytes(bytes).toString('base64url');

/** Credential store: encrypted at rest, never returned to the dashboard. */
export function credentialStore(db, secret) {
  return {
    set(name, value) {
      db.run('INSERT INTO credentials(name, ciphertext, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET ciphertext = excluded.ciphertext, updated_at = excluded.updated_at',
        name, encrypt(JSON.stringify(value), secret), new Date().toISOString());
    },
    get(name) {
      const r = db.get('SELECT ciphertext FROM credentials WHERE name = ?', name);
      return r ? JSON.parse(decrypt(r.ciphertext, secret)) : null;
    },
    has: (name) => Boolean(db.get('SELECT 1 AS x FROM credentials WHERE name = ?', name)),
    updatedAt: (name) => db.get('SELECT updated_at FROM credentials WHERE name = ?', name)?.updated_at || null,
    remove: (name) => db.run('DELETE FROM credentials WHERE name = ?', name)
  };
}
