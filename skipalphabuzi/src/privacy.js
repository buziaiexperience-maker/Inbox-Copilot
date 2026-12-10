// Personal data handling for inbound form submissions and erasure ("forget me") requests.
import { all, one, run, insert, now } from './db.js';
import { encrypt, decrypt, emailHash, normEmail, stableEmailHash, dataKeyFingerprint } from './security.js';

/** Inbound form payloads hold name, email and phone, so they are stored encrypted. */
export const sealPayload = (payload) => encrypt(JSON.stringify(payload));
export function openPayload(stored) {
  if (!stored) return null;
  if (stored.startsWith('v1:')) { try { return JSON.parse(decrypt(stored)); } catch { return null; } }
  try { return JSON.parse(stored); } catch { return null; }
}

/** One-time upgrade: encrypt payloads that older versions stored as plain JSON. */
export function sealLegacyPayloads() {
  let n = 0;
  for (const r of all(`SELECT id, payload FROM inbound_submissions WHERE payload NOT LIKE 'v1:%'`)) {
    const p = openPayload(r.payload);
    if (!p || p.purged || p.erased) continue;
    run('UPDATE inbound_submissions SET payload = ?, email_hash = ? WHERE id = ?', sealPayload(p), p.email ? emailHash(p.email) : null, r.id);
    n++;
  }
  return n;
}

/**
 * Give older suppression entries the key-independent hash, using contacts and form submissions
 * that still hold the address. Entries whose address is no longer stored anywhere keep only the
 * keyed hash, which is why the data key must never change (see keyStatus).
 */
export function upgradeSuppression() {
  const rows = all('SELECT email_hash FROM suppression WHERE stable_hash IS NULL');
  if (!rows.length) return { upgraded: 0, keyOnly: 0 };
  const byHash = new Map();
  for (const c of all('SELECT email_hash, email_enc FROM contacts WHERE email_hash IS NOT NULL AND email_enc IS NOT NULL')) {
    try { byHash.set(c.email_hash, decrypt(c.email_enc)); } catch { /* unreadable with the current key */ }
  }
  for (const r of all('SELECT payload FROM inbound_submissions')) { const p = openPayload(r.payload); if (p?.email) byHash.set(emailHash(p.email), p.email); }
  let upgraded = 0;
  for (const r of rows) { const e = byHash.get(r.email_hash); if (e) { run('UPDATE suppression SET stable_hash = ? WHERE email_hash = ?', stableEmailHash(e), r.email_hash); upgraded++; } }
  return { upgraded, keyOnly: rows.length - upgraded };
}

/** Detect a changed DATA_ENCRYPTION_KEY: stored contacts become unreadable and old opt-outs may stop matching. */
export function keyStatus() {
  const fp = dataKeyFingerprint();
  const stored = one(`SELECT value FROM secrets WHERE key = 'data_key_fingerprint'`)?.value;
  if (!stored) { run(`INSERT INTO secrets(key, value) VALUES ('data_key_fingerprint', ?)`, fp); return { changed: false, keyOnlyOptOuts: 0 }; }
  const keyOnlyOptOuts = one('SELECT COUNT(*) n FROM suppression WHERE stable_hash IS NULL').n;
  return { changed: stored !== fp, keyOnlyOptOuts };
}

const digits = (s) => String(s || '').replace(/\D/g, '');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Erase one person: contacts, form submissions, and every place their email, name or phone
 * was copied into text (outreach, replies, activity, signals, notifications). The suppression
 * entry (a keyed hash, not the address) is kept so they are never contacted again.
 */
export function erasePerson(email, { actor = 'system', suppress } = {}) {
  const e = normEmail(email);
  const h = emailHash(e);
  const contacts = all('SELECT * FROM contacts WHERE email_hash = ?', h);
  const subs = all('SELECT * FROM inbound_submissions').map((r) => ({ ...r, p: openPayload(r.payload) }))
    .filter((r) => r.email_hash === h || normEmail(r.p?.email) === e);

  const names = new Set(), phones = new Set();
  for (const c of contacts) { if (c.name) names.add(c.name.trim()); const ph = c.phone_enc && decrypt(c.phone_enc); if (ph) phones.add(ph); }
  for (const s of subs) { if (s.p?.name) names.add(s.p.name.trim()); if (s.p?.phone) phones.add(s.p.phone); }
  const nameList = [...names].filter((n) => n.length >= 3);
  const phoneDigits = [...phones].map(digits).filter((d) => d.length >= 7);
  // Match the email, full names, and phone numbers however they were formatted.
  const patterns = [new RegExp(escapeRe(e), 'gi'), ...nameList.map((n) => new RegExp(escapeRe(n), 'gi')),
    ...phoneDigits.map((d) => new RegExp(d.slice(-10).split('').join('[^0-9]{0,3}'), 'g'))];
  const redact = (text) => (text == null ? text : patterns.reduce((t, re) => t.replace(re, '[erased]'), String(text)));
  const mentions = (text) => text != null && patterns.some((re) => { re.lastIndex = 0; return re.test(String(text)); });

  const counts = { contacts: contacts.length, submissions: subs.length, outreach: 0, activities: 0, signals: 0, notifications: 0, businesses: 0 };
  const scrub = (table, cols, key) => {
    for (const row of all(`SELECT id, ${cols.join(', ')} FROM ${table}`)) {
      if (!cols.some((c) => mentions(row[c]))) continue;
      const set = Object.fromEntries(cols.map((c) => [c, redact(row[c])]));
      run(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...cols.map((c) => set[c]), row.id);
      counts[key]++;
    }
  };
  // Their own replies are their personal data in full (they may contain other numbers or addresses):
  // erase the text, and the copies of it kept as buying-signal details.
  if (contacts.length) {
    const ids = contacts.map((c) => c.id), q = ids.map(() => '?').join(',');
    const replies = all(`SELECT response_text FROM outreach WHERE contact_id IN (${q}) AND response_text IS NOT NULL`, ...ids).map((r) => r.response_text);
    run(`UPDATE outreach SET response_text = '[erased]' WHERE contact_id IN (${q}) AND response_text IS NOT NULL`, ...ids);
    const bizIds = [...new Set(contacts.map((c) => c.business_id))];
    for (const sg of all(`SELECT id, detail FROM signals WHERE business_id IN (${bizIds.map(() => '?').join(',')}) AND type LIKE 'email_reply%'`, ...bizIds))
      if (sg.detail && replies.some((t) => t.startsWith(sg.detail) || sg.detail.startsWith(t.slice(0, 300)))) { run(`UPDATE signals SET detail = '[erased reply]' WHERE id = ?`, sg.id); counts.signals++; }
  }
  if (patterns.length) {
    scrub('outreach', ['subject', 'body', 'response_text'], 'outreach');
    scrub('activities', ['detail'], 'activities');
    scrub('signals', ['title', 'detail'], 'signals');
    scrub('notifications', ['title', 'body'], 'notifications');
    // A business record created for an individual ("Jo Rivera (individual inquiry)") or carrying their phone.
    for (const b of all('SELECT id, name, norm_name, phone FROM businesses')) {
      const personal = mentions(b.name), phone = phoneDigits.length && b.phone && phoneDigits.some((d) => digits(b.phone).endsWith(d.slice(-10)));
      if (!personal && !phone) continue;
      const name = personal ? redact(b.name) : b.name;
      run('UPDATE businesses SET name = ?, norm_name = ?, phone = ? WHERE id = ?', name, personal ? name.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim() : b.norm_name, phone ? null : b.phone, b.id);
      counts.businesses++;
    }
    // Messages written to this person greet them by first name ("Hi Erin,"): redact that too, but only there.
    const firstNames = [...new Set(nameList.map((n) => n.split(/\s+/)[0]).filter((f) => f.length >= 3))];
    if (firstNames.length && contacts.length) {
      const re = new RegExp(`\\b(${firstNames.map(escapeRe).join('|')})\\b`, 'g');
      for (const o of all(`SELECT id, body, response_text FROM outreach WHERE contact_id IN (${contacts.map(() => '?').join(',')})`, ...contacts.map((c) => c.id)))
        run('UPDATE outreach SET body = ?, response_text = ? WHERE id = ?', o.body?.replace(re, '[erased]') ?? null, o.response_text?.replace(re, '[erased]') ?? null, o.id);
    }
  }
  for (const s of subs) run(`UPDATE inbound_submissions SET payload = '{"erased":true}', email_hash = NULL WHERE id = ?`, s.id);
  for (const c of contacts) { run('UPDATE outreach SET contact_id = NULL WHERE contact_id = ?', c.id); run('DELETE FROM contacts WHERE id = ?', c.id); }
  if (suppress) suppress(e, 'erasure request', actor);
  insert('audit_log', { action: 'privacy.erase', detail: { emailHash: h.slice(0, 12), ...counts, at: now() } });
  return { deletedContacts: contacts.length, suppressed: Boolean(suppress), ...counts };
}
