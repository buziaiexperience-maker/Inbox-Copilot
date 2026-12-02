// Data quality: a 0–100 score per business record, a list of concrete issues, and
// closed-business handling. Scores are recomputed by the Data quality agent.
import { all, one, run, update, getSettings, insert, J, now } from './db.js';

const DAY = 86400e3;
export const ISSUE_LABELS = {
  stale: 'Not refreshed recently',
  no_contact: 'No way to reach them',
  invalid_email: 'Email address is invalid',
  unverified_email: 'Email unverified or risky',
  possibly_closed: 'May have closed',
  closed: 'Marked closed',
  missing_address: 'Incomplete address',
  low_confidence_industry: 'Industry uncertain'
};

/** Pure: score one record. contacts: rows with verify_status/email_hash. */
export function qualityScore(b, contacts = [], settings = getSettings()) {
  const issues = [];
  const parts = [];
  const add = (key, label, pts, max, note) => parts.push({ key, label, points: pts, max, note });
  const tech = typeof b.tech === 'string' ? J(b.tech, {}) : b.tech || {};
  const cls = (typeof b.profile === 'string' ? J(b.profile, {}) : b.profile || {})?.classification;

  const identity = [b.name, b.address, b.zip, b.lat != null].filter(Boolean).length;
  add('identity', 'Name, address & location', Math.round((identity / 4) * 20), 20, identity < 4 ? 'Missing address or location' : 'Complete');
  if (!b.address || !b.zip) issues.push('missing_address');

  const emails = contacts.filter((c) => c.email_hash);
  const valid = emails.filter((c) => c.verify_status === 'valid');
  const usable = emails.filter((c) => !['invalid'].includes(c.verify_status));
  let reach = 0, reachNote;
  if (valid.length) { reach = 25; reachNote = 'Verified email on file'; }
  else if (usable.length) { reach = 12; reachNote = 'Email not verified yet'; issues.push('unverified_email'); }
  else if (b.phone) { reach = 8; reachNote = 'Phone only'; }
  else { reachNote = 'No contact route'; issues.push('no_contact'); }
  if (emails.length && !usable.length) issues.push('invalid_email');
  add('contact', 'Contact route', reach, 25, reachNote);

  const siteOk = b.website && tech.reachable !== false;
  add('website', 'Website', siteOk ? 10 : b.website ? 3 : 0, 10, !b.website ? 'No website listed' : tech.reachable === false ? 'Website did not load on last check' : 'Listed');

  const conf = cls?.confidence ?? 0;
  add('industry', 'Industry classification', conf >= 0.8 ? 10 : conf >= 0.6 ? 5 : 0, 10, cls ? `${Math.round(conf * 100)}% confidence (${cls.basis})` : 'Unclassified');
  if (conf < 0.6) issues.push('low_confidence_industry');

  const refresh = settings.automation.refreshDays;
  const age = b.last_enriched_at ? (Date.now() - new Date(b.last_enriched_at).getTime()) / DAY : Infinity;
  add('freshness', 'Freshness', age <= refresh ? 20 : age <= refresh * 2 ? 10 : 0, 20, Number.isFinite(age) ? `Refreshed ${Math.round(age)} days ago` : 'Never enriched');
  if (age > refresh) issues.push('stale');

  const sources = typeof b.sources === 'string' ? J(b.sources, []) : b.sources || [];
  add('verification', 'Verified across sources', b.verification === 'verified' ? 15 : sources.length > 1 ? 10 : 5, 15, b.verification === 'verified' ? 'Verified record' : `${sources.length || 1} source(s)`);

  if (b.status === 'closed') issues.push('closed');
  else if ((tech.unreachableStreak || 0) >= 2) issues.push('possibly_closed');

  const score = b.status === 'closed' ? 0 : parts.reduce((s, p) => s + p.points, 0);
  return { score, parts, issues };
}

/** Recompute all scores and build the issue report. */
export function qualityReport({ demo = '', persist = true, limitPerIssue = 25 } = {}) {
  const s = getSettings();
  const d = demo === 'exclude' ? 'AND b.is_demo = 0' : demo === 'only' ? 'AND b.is_demo = 1' : '';
  const biz = all(`SELECT b.*, l.id AS lead_id, l.stage FROM businesses b LEFT JOIN leads l ON l.business_id = b.id WHERE 1=1 ${d}`);
  const contacts = all('SELECT business_id, email_hash, verify_status, verified_at FROM contacts');
  const byBiz = new Map();
  for (const c of contacts) (byBiz.get(c.business_id) || byBiz.set(c.business_id, []).get(c.business_id)).push(c);
  const issues = Object.fromEntries(Object.keys(ISSUE_LABELS).map((k) => [k, []]));
  let total = 0;
  for (const b of biz) {
    const q = qualityScore(b, byBiz.get(b.id) || [], s);
    total += q.score;
    if (persist && q.score !== b.quality_score) update('businesses', b.id, { quality_score: q.score });
    for (const i of q.issues) issues[i].push({ businessId: b.id, leadId: b.lead_id, name: b.name, score: q.score, isDemo: b.is_demo, stage: b.stage });
  }
  const reverifyCutoff = new Date(Date.now() - s.deliverability.reverifyDays * DAY).toISOString();
  const emailRows = all(`SELECT c.verify_status, c.verified_at FROM contacts c JOIN businesses b ON b.id = c.business_id WHERE c.email_hash IS NOT NULL ${d}`);
  const verification = { valid: 0, risky: 0, invalid: 0, unknown: 0, unverified: 0 };
  for (const c of emailRows) verification[c.verify_status && c.verify_status !== 'unverified' ? c.verify_status : 'unverified']++;
  return {
    records: biz.length, averageScore: biz.length ? Math.round(total / biz.length) : null,
    freshShare: biz.length ? Math.round((1 - issues.stale.length / biz.length) * 1000) / 10 : null,
    emails: emailRows.length, verification,
    verifiedRecentlyShare: emailRows.length ? Math.round((emailRows.filter((c) => c.verified_at && c.verified_at >= reverifyCutoff && c.verify_status !== 'unknown').length / emailRows.length) * 1000) / 10 : null,
    issues: Object.fromEntries(Object.entries(issues).map(([k, v]) => [k, { label: ISSUE_LABELS[k], count: v.length, items: v.sort((a, b) => a.score - b.score).slice(0, limitPerIssue) }])),
    includesDemo: biz.some((b) => b.is_demo)
  };
}

/** Mark a business closed: blocks outreach, cancels queued messages and response clocks. */
export function markClosed(businessId, reason, actor = 'user') {
  const b = one('SELECT * FROM businesses WHERE id = ?', businessId);
  if (!b) throw new Error('Business not found');
  update('businesses', businessId, { status: 'closed', status_reason: reason || 'Closed', updated_at: now() });
  const lead = one('SELECT id, is_demo FROM leads WHERE business_id = ?', businessId);
  if (lead) {
    run(`UPDATE outreach SET status = 'cancelled' WHERE lead_id = ? AND status IN ('pending_approval','approved','blocked')`, lead.id);
    run(`UPDATE response_slas SET status = 'cancelled', cancel_reason = 'business closed' WHERE lead_id = ? AND status IN ('open','breached')`, lead.id);
    insert('activities', { lead_id: lead.id, type: 'business_closed', detail: `Marked closed${reason ? `: ${reason}` : ''}`, actor, is_demo: lead.is_demo, at: now() });
  }
  return { ok: true };
}
export function reopenBusiness(businessId, actor = 'user') {
  update('businesses', businessId, { status: 'active', status_reason: null, updated_at: now() });
  const lead = one('SELECT id, is_demo FROM leads WHERE business_id = ?', businessId);
  if (lead) insert('activities', { lead_id: lead.id, type: 'business_reopened', detail: 'Marked active again', actor, is_demo: lead.is_demo, at: now() });
  return { ok: true };
}
