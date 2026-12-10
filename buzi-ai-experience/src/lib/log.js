// Structured JSON logs to stdout, plus an append-only audit log in the database.

const SECRET_KEYS = /(token|secret|password|key|authorization|cookie)/i;

export function redact(value, depth = 0) {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1);
  return out;
}

export function log(level, msg, fields = {}) {
  if (process.env.LOG_SILENT === '1' && level !== 'error') return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...redact(fields) });
  (level === 'error' ? process.stderr : process.stdout).write(line + '\n');
}

export function audit(db, actor, action, target = '', detail = {}) {
  db.run('INSERT INTO audit_log(at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)',
    new Date().toISOString(), actor, action, target, JSON.stringify(redact(detail)));
  log('info', 'audit', { actor, action, target });
}
