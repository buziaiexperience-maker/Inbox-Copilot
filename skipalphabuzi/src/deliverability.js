// Deliverability: email verification, bounce/complaint feedback, automatic sending pause,
// warm-up caps and sending-domain health (SPF, DKIM, DMARC, MX).
//
// What "valid" means here: the address is well-formed, not disposable, and its domain has a
// mail server. It does NOT prove the mailbox exists — only a mailbox-level verifier (or a send)
// can. The UI says so.
import crypto from 'node:crypto';
import dnsDefault from 'node:dns/promises';
import { all, one, run, insert, update, getSettings, saveSetting, now } from './db.js';
import { config } from './config.js';
import { decrypt, emailHash, isEmail, normEmail } from './security.js';

let dns = dnsDefault;
/** Tests (and offline environments) can inject a resolver: { resolveMx, resolveTxt }. */
export const setResolver = (r) => { dns = r || dnsDefault; mxCache.clear(); probe = null; };

const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'throwawaymail.com', 'yopmail.com', 'getnada.com', 'trashmail.com', 'sharklasers.com', 'dispostable.com', 'maildrop.cc', 'fakeinbox.com', 'mintemail.com', 'mohmal.com', 'emailondeck.com', 'tempail.com', 'burnermail.io', 'spamgourmet.com', 'mailnesia.com', 'mytemp.email', 'tempr.email', 'discard.email', 'moakt.com', 'inboxkitten.com', 'mailcatch.com', 'spambox.us', 'jetable.org', 'trash-mail.com']);
export const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'live.com', 'aol.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'gmx.com', 'zoho.com', 'yandex.com', 'mail.com']);

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('DNS timeout'), { code: 'ETIMEOUT' })), ms))]);
const mxCache = new Map();
let probe = null; // { ok, at } — is DNS working at all?

/** If even gmail.com has no MX, DNS is broken here: report "unknown", never "invalid". */
async function dnsWorks() {
  if (probe && Date.now() - probe.at < 10 * 60e3) return probe.ok;
  try { const mx = await withTimeout(dns.resolveMx('gmail.com'), 5000); probe = { ok: mx.length > 0, at: Date.now() }; }
  catch { probe = { ok: false, at: Date.now() }; }
  return probe.ok;
}

async function lookupMx(domain) {
  const c = mxCache.get(domain);
  if (c && Date.now() - c.at < 3600e3) return c;
  let out;
  try {
    const mx = await withTimeout(dns.resolveMx(domain), 5000);
    out = { ok: mx.length > 0, host: mx.sort((a, b) => a.priority - b.priority)[0]?.exchange || null };
  } catch (e) {
    const missing = ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(e.code);
    out = missing && (await dnsWorks()) ? { ok: false, missing: true } : { ok: false, error: e.code || e.message };
  }
  out.at = Date.now();
  mxCache.set(domain, out);
  return out;
}

/** Synthetic, deterministic verification for demo contacts (fictional .example domains). */
function demoVerify(email) {
  const h = parseInt(crypto.createHash('sha1').update(email).digest('hex').slice(0, 6), 16) % 100;
  if (h < 6) return { status: 'invalid', reason: 'Mailbox does not exist (simulated demo result)' };
  if (h < 16) return { status: 'risky', reason: 'Domain accepts all addresses (simulated demo result)' };
  return { status: 'valid', reason: 'Mail server found (simulated demo result)' };
}

/** → { status: valid | risky | invalid | unknown, reason } */
export async function verifyEmail(email, { demo = false } = {}) {
  email = normEmail(email);
  if (!isEmail(email)) return { status: 'invalid', reason: 'Not a valid email address' };
  const domain = email.split('@')[1];
  if (DISPOSABLE.has(domain)) return { status: 'invalid', reason: 'Disposable / temporary email domain' };
  if (demo) return demoVerify(email);
  if (!config.emailVerify) return { status: 'unknown', reason: 'Verification disabled (EMAIL_VERIFY=0)' };
  const mx = await lookupMx(domain);
  if (mx.missing) return { status: 'invalid', reason: `${domain} has no mail server` };
  if (mx.error) return { status: 'unknown', reason: `Couldn't check the mail server right now (${mx.error})` };
  if (!mx.ok) return { status: 'risky', reason: `${domain} publishes no MX record` };
  return { status: 'valid', reason: `Mail server found (${mx.host}) — mailbox itself not confirmed` };
}

export async function verifyContact(contactId) {
  const c = one('SELECT * FROM contacts WHERE id = ?', contactId);
  if (!c?.email_enc) return null;
  // Hard evidence from real sends outranks a DNS check.
  if (c.verify_reason === 'Hard bounce') return { status: 'invalid', reason: c.verify_reason };
  const r = await verifyEmail(decrypt(c.email_enc), { demo: Boolean(c.is_demo) });
  update('contacts', c.id, { verify_status: r.status, verify_reason: r.reason, verified_at: now() });
  return r;
}

/** Verify contacts that were never checked or are older than reverifyDays. */
export async function verifyStaleContacts({ limit = 100, businessId = null } = {}) {
  const days = getSettings().deliverability.reverifyDays;
  const cutoff = new Date(Date.now() - days * 86400e3).toISOString();
  const rows = all(`SELECT id FROM contacts WHERE email_enc IS NOT NULL AND (verified_at IS NULL OR verified_at < ?) ${businessId ? 'AND business_id = ?' : ''} LIMIT ?`, cutoff, ...(businessId ? [businessId] : []), limit);
  const counts = { valid: 0, risky: 0, invalid: 0, unknown: 0 };
  for (const { id } of rows) { const r = await verifyContact(id); if (r) counts[r.status]++; }
  return { checked: rows.length, ...counts };
}
export const needsVerification = (c, s = getSettings().deliverability) =>
  Boolean(c?.email_enc) && (!c.verified_at || Date.now() - new Date(c.verified_at).getTime() > s.reverifyDays * 86400e3 || c.verify_status === 'unknown');

// ---------- sending health & automatic pause ----------
export function sendingHealth({ demo = '', windowDays } = {}) {
  const s = getSettings().deliverability;
  const days = windowDays ?? s.windowDays;
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const d = demo === 'exclude' ? 'AND is_demo = 0' : demo === 'only' ? 'AND is_demo = 1' : '';
  const r = one(`SELECT COUNT(*) sent,
      SUM(delivery_status IN ('delivered','opened','clicked')) delivered,
      SUM(bounce_type = 'hard') hard, SUM(bounce_type = 'soft') soft, SUM(complained_at IS NOT NULL) complaints, MAX(is_demo) demo
    FROM outreach WHERE status = 'sent' AND sent_at >= ? ${d}`, since);
  const sent = r.sent || 0;
  const rate = (x) => (sent ? Math.round(((x || 0) / sent) * 10000) / 100 : null);
  return { windowDays: days, sent, delivered: r.delivered || 0, hardBounces: r.hard || 0, softBounces: r.soft || 0, complaints: r.complaints || 0,
    deliveredRate: rate(r.delivered), bounceRate: rate(r.hard), complaintRate: rate(r.complaints), includesDemo: Boolean(r.demo),
    limits: { maxBounceRate: s.maxBounceRate, maxComplaintRate: s.maxComplaintRate, minSample: s.minSample } };
}

export const sendingPaused = () => getSettings().deliverability.pausedAt || null;

export function pauseSending(reason, actor = 'system') {
  const s = getSettings().deliverability;
  if (s.pausedAt) return false;
  saveSetting('deliverability', { ...s, pausedAt: now(), pauseReason: reason });
  insert('audit_log', { action: 'deliverability.paused', detail: { reason, actor } });
  for (const u of all(`SELECT id FROM users WHERE role IN ('admin','manager')`))
    insert('notifications', { type: 'sending_paused', title: 'Outreach sending paused', body: reason, user_id: u.id });
  return true;
}
export function resumeSending(user) {
  const s = getSettings().deliverability;
  saveSetting('deliverability', { ...s, pausedAt: null, pauseReason: null, resumedAt: now(), resumedBy: user.email });
  insert('audit_log', { user_id: user.id, action: 'deliverability.resumed', detail: { previousReason: s.pauseReason } });
}

/** Circuit breaker over real (non-demo) sends. Demo data can never pause real sending. */
export function checkCircuit() {
  const s = getSettings().deliverability;
  if (!s.autoPause || s.pausedAt) return { paused: Boolean(s.pausedAt) };
  const h = sendingHealth({ demo: 'exclude' });
  // One complaint is already a strong signal; bounce rates need a minimum sample to mean anything.
  if (h.complaints && h.complaintRate > s.maxComplaintRate && (h.sent >= s.minSample || h.complaints >= 2))
    return { paused: pauseSending(`Spam complaint rate ${h.complaintRate}% is over the ${s.maxComplaintRate}% limit (${h.complaints} of ${h.sent} sends, last ${h.windowDays} days).`) };
  if (h.sent >= s.minSample && h.bounceRate > s.maxBounceRate)
    return { paused: pauseSending(`Hard bounce rate ${h.bounceRate}% is over the ${s.maxBounceRate}% limit (${h.hardBounces} of ${h.sent} sends, last ${h.windowDays} days).`) };
  return { paused: false, health: h };
}

/** Today's send limit: the configured cap, or the warm-up ramp while a new domain builds reputation. */
export function effectiveDailyCap(settings = getSettings()) {
  const cap = settings.outreach.dailySendCap;
  const w = settings.deliverability.warmup;
  if (!w?.enabled || !w.startDate) return { cap, warmup: false };
  const day = Math.max(0, Math.floor((Date.now() - new Date(w.startDate).getTime()) / 86400e3));
  const ramp = Math.round(w.startCap * (1 + w.dailyIncreasePct / 100) ** day);
  return ramp >= cap ? { cap, warmup: false, warmupComplete: true, day } : { cap: ramp, warmup: true, day };
}

// ---------- bounce / complaint / delivery events ----------
/** Normalize a provider webhook (Resend) or the generic format into { event, providerRef, email, bounceType, at }. */
export function normalizeEvent(body = {}) {
  if (typeof body.type === 'string' && body.type.startsWith('email.')) {
    const d = body.data || {};
    const event = { 'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.complained': 'complained', 'email.delivery_delayed': 'delayed', 'email.opened': 'opened', 'email.clicked': 'clicked' }[body.type];
    const bt = String(d.bounce?.type || d.bounce_type || '').toLowerCase();
    return { event, providerRef: d.email_id || d.id || null, email: Array.isArray(d.to) ? d.to[0] : d.to || null, bounceType: /transient|soft|temporary/.test(bt) ? 'soft' : 'hard', at: body.created_at || now() };
  }
  const event = { bounce: 'bounced', bounced: 'bounced', complaint: 'complained', complained: 'complained', spam: 'complained', delivered: 'delivered', delivery: 'delivered' }[String(body.event || '').toLowerCase()];
  return { event, providerRef: body.providerRef || body.messageId || null, email: body.email || null, bounceType: String(body.bounceType || 'hard').toLowerCase() === 'soft' ? 'soft' : 'hard', at: body.at || now() };
}

/** Apply one delivery event. Returns what changed. Handlers injected to avoid import cycles. */
export function handleEmailEvent(raw, { applyEvent, logActivity, suppress }) {
  const e = normalizeEvent(raw);
  if (!e.event) return { ignored: 'unsupported event type' };
  let o = e.providerRef ? one('SELECT * FROM outreach WHERE provider_ref = ?', e.providerRef) : null;
  if (!o && isEmail(e.email)) o = one(`SELECT o.* FROM outreach o JOIN contacts c ON c.id = o.contact_id WHERE c.email_hash = ? AND o.status = 'sent' ORDER BY o.sent_at DESC`, emailHash(e.email));
  if (!o) return { ignored: 'no matching sent message' };
  const c = o.contact_id ? one('SELECT * FROM contacts WHERE id = ?', o.contact_id) : null;
  const email = c?.email_enc ? decrypt(c.email_enc) : e.email;
  const s = getSettings().deliverability;
  if (e.event === 'delivered' || e.event === 'opened' || e.event === 'clicked') {
    if (!o.bounce_type) update('outreach', o.id, { delivery_status: e.event, delivered_at: o.delivered_at || e.at });
    return { outreachId: o.id, event: e.event };
  }
  if (e.event === 'delayed') return { outreachId: o.id, event: 'delayed' };
  if (e.event === 'bounced' && e.bounceType === 'soft') {
    update('outreach', o.id, { delivery_status: 'bounced', bounce_type: 'soft', bounced_at: e.at });
    if (c) {
      const n = (c.soft_bounces || 0) + 1;
      update('contacts', c.id, { soft_bounces: n, ...(n >= s.softBounceLimit ? { verify_status: 'risky', verify_reason: `${n} temporary bounces` } : {}) });
    }
    logActivity(o.lead_id, 'email_bounced', 'Temporary (soft) bounce — will retry on the next approved touch', 'provider', o.is_demo);
    return { outreachId: o.id, event: 'soft_bounce' };
  }
  if (e.event === 'bounced') {
    update('outreach', o.id, { delivery_status: 'bounced', bounce_type: 'hard', bounced_at: e.at });
    if (c) update('contacts', c.id, { verify_status: 'invalid', verify_reason: 'Hard bounce', verified_at: e.at });
    if (email) suppress(email, 'hard bounce', 'provider');
    run(`UPDATE outreach SET status = 'cancelled' WHERE contact_id = ? AND status IN ('pending_approval','approved','blocked')`, o.contact_id);
    logActivity(o.lead_id, 'email_bounced', 'Hard bounce — address marked invalid and suppressed', 'provider', o.is_demo);
  }
  if (e.event === 'complained') {
    update('outreach', o.id, { delivery_status: 'complained', complained_at: e.at });
    if (email) suppress(email, 'spam complaint', 'provider');
    applyEvent(o.lead_id, 'unsubscribed', { actor: 'provider', detail: 'Marked our email as spam' });
    for (const u of all(`SELECT id FROM users WHERE role IN ('admin','manager')`))
      insert('notifications', { type: 'spam_complaint', title: 'Spam complaint received', body: 'A recipient marked an outreach email as spam. They are suppressed; review your targeting and copy.', lead_id: o.lead_id, user_id: u.id });
  }
  const breaker = o.is_demo ? null : checkCircuit();
  return { outreachId: o.id, event: e.event === 'bounced' ? 'hard_bounce' : e.event, paused: breaker?.paused || false };
}

/** Svix-style signature check (used by Resend webhooks). */
export function verifySvix(rawBody, headers, secret) {
  const id = headers['svix-id'], ts = headers['svix-timestamp'], sig = headers['svix-signature'];
  if (!id || !ts || !sig || !secret) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest('base64');
  return String(sig).split(' ').some((part) => {
    const v = part.split(',')[1];
    return v && v.length === expected.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected));
  });
}

// ---------- sending-domain health ----------
const txt = async (name) => (await withTimeout(dns.resolveTxt(name), 5000)).map((chunks) => chunks.join(''));
const SIMULATED = (domain) => ({
  domain, simulated: true, checkedAt: now(),
  checks: [
    { key: 'mx', label: 'Mail server (MX)', status: 'pass', detail: 'mx1.demo.example (simulated)' },
    { key: 'spf', label: 'SPF', status: 'pass', detail: 'v=spf1 include:amazonses.com ~all (simulated)' },
    { key: 'dkim', label: 'DKIM', status: 'pass', detail: 'Found at resend._domainkey (simulated)' },
    { key: 'dmarc', label: 'DMARC', status: 'warn', detail: 'p=none — monitoring only. Move to p=quarantine once reports look clean. (simulated)' }
  ]
});

export async function domainHealth(settings = getSettings()) {
  const sender = normEmail(settings.company.senderEmail);
  const s = settings.deliverability;
  const checks = [];
  const add = (key, label, status, detail, fix) => checks.push({ key, label, status, detail, fix });
  if (!isEmail(sender)) {
    add('sender', 'Sender address', 'fail', 'No sender email set.', 'Set Settings › Company › Sender email to an address on your own domain.');
    return finish({ domain: null, checks }, settings);
  }
  const domain = sender.split('@')[1];
  if (config.demo && domain.endsWith('.example')) return finish(SIMULATED(domain), settings);
  if (FREE_MAIL.has(domain)) add('sender', 'Sender address', 'fail', `${domain} is a free mailbox provider.`, 'Send from your own domain (e.g. you@yourcompany.com). Free-mail addresses can\'t pass DMARC for bulk sending.');
  else add('sender', 'Sender address', 'pass', `Sending as ${sender}`);
  const dnsOk = await dnsWorks();
  if (!dnsOk) { add('dns', 'DNS lookups', 'warn', 'DNS is not reachable from this server, so records could not be checked.', 'Re-check from the deployed server.'); return finish({ domain, checks }, settings); }
  const mx = await lookupMx(domain);
  add('mx', 'Mail server (MX)', mx.ok ? 'pass' : 'warn', mx.ok ? mx.host : 'No MX record — replies and bounce reports may not reach you.', mx.ok ? null : 'Add MX records for your mailbox provider so prospects can reply.');
  let rootTxt = [];
  try { rootTxt = await txt(domain); } catch { /* no TXT */ }
  const spf = rootTxt.filter((t) => /^v=spf1/i.test(t));
  if (!spf.length) add('spf', 'SPF', 'fail', 'No SPF record.', `Add a TXT record on ${domain}: v=spf1 include:<your sending provider> ~all (your provider shows the exact value).`);
  else if (spf.length > 1) add('spf', 'SPF', 'fail', 'More than one SPF record — receivers treat this as an error.', 'Merge them into a single v=spf1 record.');
  else if (/[+?]all\b/.test(spf[0])) add('spf', 'SPF', 'warn', `${spf[0]}`, 'End the record with ~all or -all; +all lets anyone send as you.');
  else add('spf', 'SPF', 'pass', spf[0]);
  let dkim = null;
  for (const sel of s.dkimSelectors) {
    try { const r = await txt(`${sel}._domainkey.${domain}`); if (r.some((t) => /v=DKIM1|p=/i.test(t))) { dkim = sel; break; } } catch { /* try next */ }
  }
  add('dkim', 'DKIM', dkim ? 'pass' : 'warn', dkim ? `Found at ${dkim}._domainkey` : `Not found at common selectors (${s.dkimSelectors.join(', ')}).`, dkim ? null : 'Add the DKIM record your sending provider gives you, or add its selector in Settings › Deliverability.');
  let dmarc = [];
  try { dmarc = (await txt(`_dmarc.${domain}`)).filter((t) => /^v=DMARC1/i.test(t)); } catch { /* none */ }
  if (!dmarc.length) add('dmarc', 'DMARC', 'fail', 'No DMARC record.', `Add a TXT record at _dmarc.${domain}: v=DMARC1; p=none; rua=mailto:dmarc@${domain} — Gmail and Yahoo require one for bulk senders.`);
  else {
    const p = (dmarc[0].match(/\bp=(\w+)/i) || [])[1]?.toLowerCase();
    add('dmarc', 'DMARC', p === 'none' ? 'warn' : 'pass', dmarc[0], p === 'none' ? 'p=none only monitors. Move to p=quarantine once your reports show legitimate mail passing.' : null);
  }
  return finish({ domain, checks, checkedAt: now() }, settings);
}
function finish(r, settings) {
  const manual = settings.outreach.provider !== 'resend' || !config.resendKey;
  r.checks.push(manual
    ? { key: 'unsub', label: 'One-click unsubscribe', status: 'warn', detail: 'Manual sends from your own mailbox carry the unsubscribe link but not the one-click header.', fix: 'Use a sending provider (Resend) for volume; it adds List-Unsubscribe one-click headers automatically.' }
    : { key: 'unsub', label: 'One-click unsubscribe', status: 'pass', detail: 'List-Unsubscribe + one-click POST headers on every message.' });
  r.checks.push(settings.company.physicalAddress
    ? { key: 'address', label: 'Postal address (CAN-SPAM)', status: 'pass', detail: settings.company.physicalAddress }
    : { key: 'address', label: 'Postal address (CAN-SPAM)', status: 'fail', detail: 'Missing — outreach is blocked until set.', fix: 'Settings › Company › Physical postal address.' });
  r.overall = r.checks.some((c) => c.status === 'fail') ? 'fail' : r.checks.some((c) => c.status === 'warn') ? 'warn' : 'pass';
  r.checkedAt ||= now();
  saveSetting('deliverability', { ...getSettings().deliverability, lastDomainCheck: r });
  return r;
}
