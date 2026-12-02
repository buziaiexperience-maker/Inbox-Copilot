// Explainable 0–100 lead score. computeScore() is pure (easy to test); rescoreLead() loads
// the data, applies it and records class changes.
import { all, getSettings, J, one, update, now, insert } from './db.js';
import { industryLabel } from './industries.js';
import { CATEGORY_LABELS, SIGNAL_TYPES } from './signals.js';
import { historicalRates } from './learning.js';

const DAY = 86400e3;
const ageDays = (iso, at = Date.now()) => Math.max(0, (at - new Date(iso).getTime()) / DAY);
const decay = (iso, halfLife) => 0.5 ** (ageDays(iso) / halfLife);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const combine = (xs) => 1 - xs.reduce((p, x) => p * (1 - clamp01(x)), 1); // noisy-OR

export function classFor(score, t = { hot: 80, warm: 60, cold: 30 }) {
  return score >= t.hot ? 'hot' : score >= t.warm ? 'warm' : score >= t.cold ? 'cold' : 'low';
}

/** Best-matching ICP for a business, with a 0–1 fit and reasons. */
export function icpFit(biz, icps, distanceMi, needTypes) {
  let best = { fit: 0, icp: null, reasons: ['No active Ideal Customer Profile matches this business'] };
  for (const icp of icps) {
    const inds = J(icp.industries, icp.industries) || [];
    const reasons = [];
    let fit = 0;
    if (!inds.length || inds.includes(biz.industry)) { fit += 0.4; reasons.push(`Industry matches (${industryLabel(biz.industry)})`); }
    else continue; // industry is a hard requirement of an ICP
    const emp = biz.employees_est;
    if (emp == null) { fit += 0.1; reasons.push('Company size unknown'); }
    else if ((icp.min_employees == null || emp >= icp.min_employees) && (icp.max_employees == null || emp <= icp.max_employees)) { fit += 0.2; reasons.push(`Size in range (~${emp} employees)`); }
    else reasons.push(`Size outside ICP range (~${emp} employees)`);
    const yrs = biz.founded_year ? new Date().getFullYear() - biz.founded_year : null;
    if (yrs == null) fit += 0.075;
    else if ((icp.min_years == null || yrs >= icp.min_years) && (icp.max_years == null || yrs <= icp.max_years)) { fit += 0.15; reasons.push(`${yrs} years in business fits`); }
    if (icp.max_distance_mi == null || distanceMi == null) fit += 0.075;
    else if (distanceMi <= icp.max_distance_mi) { fit += 0.15; reasons.push(`Within ${icp.max_distance_mi} mi service area`); }
    const needs = J(icp.needs, icp.needs) || [];
    const hit = needs.filter((n) => needTypes.includes(n));
    if (!needs.length) fit += 0.05;
    else if (hit.length) { fit += 0.1; reasons.push(`Shows needs this offer solves: ${hit.map((h) => SIGNAL_TYPES[h]?.label || h).join(', ')}`); }
    if (fit > best.fit) best = { fit: Math.min(1, fit), icp, reasons };
  }
  return best;
}

/**
 * ctx: { business, lead, signals, icps, contacts, settings, history, suppressed }
 * Returns { score, class, factors[], gate, why[], recommendedAction, evidence }.
 */
export function computeScore(ctx) {
  const { business: b, lead, signals = [], icps = [], contacts = [], settings, history, suppressed } = ctx;
  const W = settings.scoring.weights, T = settings.scoring.thresholds;
  const active = signals.filter((s) => ageDays(s.observed_at) <= 365);
  const by = (c) => active.filter((s) => s.category === c);
  const intent = by('verified_intent'), engage = by('engagement'), triggers = by('trigger_event'), needs = by('inferred_need');
  const dist = lead?.distance_mi;

  const fit = icpFit(b, icps.filter((i) => i.active), dist, needs.map((n) => n.type));
  const prox = dist == null ? 0.3 : dist <= 5 ? 1 : clamp01(1 - (dist - 5) / 95);
  const indPriority = icps.some((i) => i.active && (J(i.industries, i.industries) || []).includes(b.industry)) ? 1 : 0.3;
  const needScore = combine(needs.map((s) => s.confidence * 0.6));
  const intentScore = combine(intent.map((s) => s.confidence * decay(s.observed_at, 30)));
  const engageScore = combine(engage.map((s) => s.confidence * decay(s.observed_at, 21)));
  const newest = [...intent, ...engage, ...triggers].map((s) => ageDays(s.observed_at)).sort((a, c) => a - c)[0];
  const urgency = newest == null ? 0 : newest <= 7 ? 1 : newest <= 30 ? 0.6 : newest <= 90 ? 0.3 : 0.1;
  const ok = (c) => c.email_hash && c.verify_status !== 'invalid';
  const named = contacts.find((c) => !c.is_role_account && ok(c));
  const role = contacts.find((c) => c.is_role_account && ok(c));
  const contactability = suppressed ? 0 : named ? 1 : role || b.public_email ? 0.7 : b.phone ? 0.4 : b.website ? 0.3 : 0;
  const sources = J(b.sources, []) || [];
  const reliability = b.verification === 'verified' ? 1 : sources.length > 1 ? 0.8 : 0.5;
  const hist = history?.industry?.[b.industry];
  const histScore = hist && hist.n >= 5 ? clamp01(hist.rate / Math.max(0.01, 2 * history.baseline)) : 0.5;

  const f = (key, label, value, reason) => ({ key, label, weight: W[key], value: Math.round(value * 100) / 100, points: Math.round(W[key] * value * 10) / 10, reason });
  const factors = [
    f('icpFit', 'ICP alignment', fit.fit, fit.icp ? `Best match: ${fit.icp.name}. ${fit.reasons.join('; ')}` : fit.reasons[0]),
    f('proximity', 'Geographic proximity', prox, dist == null ? 'Distance unknown' : `${dist.toFixed(1)} mi from ${lead.ref_label || 'reference point'}`),
    f('industry', 'Industry relevance', indPriority, indPriority === 1 ? `${industryLabel(b.industry)} is a target industry` : `${industryLabel(b.industry)} is not in an active ICP`),
    f('needs', 'Business needs', needScore, needs.length ? needs.map((s) => s.title).join('; ') : 'No observable needs detected'),
    f('intent', 'Buying intent', intentScore, intent.length ? intent.map((s) => `${s.title} (${Math.round(ageDays(s.observed_at))}d ago)`).join('; ') : 'No verified buying intent'),
    f('engagement', 'Engagement history', engageScore, engage.length ? engage.map((s) => s.title).join('; ') : 'No engagement yet'),
    f('urgency', 'Urgency', urgency, newest == null ? 'No recent events' : `Most recent event ${Math.round(newest)} days ago`),
    f('contactability', 'Contactability', contactability, suppressed ? 'Suppressed — do not contact' : named ? 'Named decision-maker email on file' : role || b.public_email ? 'Generic business inbox only' : b.phone ? 'Phone only' : b.website ? 'Website only' : 'No contact route'),
    f('reliability', 'Data reliability', reliability, b.verification === 'verified' ? 'Verified record' : `${sources.length || 1} source(s), unverified`),
    f('historical', 'Historical conversion', histScore, hist && hist.n >= 5 ? `${Math.round(hist.rate * 100)}% win rate in ${industryLabel(b.industry)} (n=${hist.n}) vs ${Math.round(history.baseline * 100)}% overall` : 'Not enough closed deals yet — neutral')
  ];
  let raw = Math.round(factors.reduce((s, x) => s + x.points, 0));

  // Evidence gates: contact data and inferred needs alone can never make a lead warm/hot.
  const strongIntent = intent.filter((s) => s.confidence >= 0.6 && ageDays(s.observed_at) <= 90);
  const strongEngage = engage.filter((s) => s.confidence >= 0.6 && ageDays(s.observed_at) <= 60);
  let gate = null, score = raw;
  if (!strongIntent.length && !strongEngage.length && raw >= T.warm) {
    score = T.warm - 1; gate = `Capped at ${score}: warm/hot requires verified buying intent or engagement evidence, and none was found.`;
  } else if (!strongIntent.length && strongEngage.length < 2 && raw >= T.hot) {
    score = T.hot - 1; gate = `Capped at ${score}: hot requires verified intent (or repeated engagement).`;
  }
  score = Math.max(0, Math.min(100, score));
  const cls = classFor(score, T);

  const why = [];
  if (fit.icp) why.push(`Fits ICP "${fit.icp.name}"`);
  if (dist != null) why.push(`${dist.toFixed(1)} mi away`);
  for (const s of [...intent, ...engage, ...triggers].slice(0, 4)) why.push(`${CATEGORY_LABELS[s.category]}: ${s.title}`);
  if (!why.length && needs.length) why.push(`Possible need: ${needs[0].title}`);

  return { score, rawScore: raw, class: cls, factors, gate, why, recommendedAction: nextBestAction({ cls, intent, engage, needs, triggers, contactability, suppressed, lead }), computedAt: now(),
    evidence: { verifiedIntent: strongIntent.length, engagement: strongEngage.length, triggers: triggers.length, inferredNeeds: needs.length } };
}

export function nextBestAction({ cls, intent, engage, needs, triggers, contactability, suppressed, lead }) {
  if (suppressed) return { action: 'do_not_contact', text: 'Contact opted out — do not reach out. Keep record for suppression only.' };
  const stage = lead?.stage;
  if (['won', 'lost'].includes(stage)) return { action: 'none', text: stage === 'won' ? 'Customer — schedule a check-in and ask for a referral.' : 'Closed lost — revisit in long-term nurture.' };
  if (stage === 'meeting') return { action: 'prepare_meeting', text: 'Prepare discovery agenda from the profile; confirm the meeting 24h ahead.' };
  if (stage === 'proposal' || stage === 'negotiation') return { action: 'follow_up', text: 'Follow up on the proposal; address open objections.' };
  if (intent.length) return { action: 'respond_now', text: `Respond now to "${intent[0].title}" (response deadline running) and offer a discovery call.` };
  if (cls === 'warm' || engage.length) return { action: 'personal_follow_up', text: `Send a personal follow-up referencing ${engage[0]?.title.toLowerCase() || 'their engagement'} and propose a time to talk.` };
  if (contactability === 0) return { action: 'find_contact', text: 'Find a verified business contact route (website contact page or listed business email).' };
  if (needs.length || triggers.length) return { action: 'draft_outreach', text: `Draft personalized intro outreach about ${(triggers[0] || needs[0]).title.toLowerCase()} (needs approval).` };
  return { action: 'nurture', text: 'Low evidence — keep in nurture and refresh signals later.' };
}

/** Recompute and persist a lead's score. Returns the result and fires a notification on promotion to hot. */
export function rescoreLead(leadId, settings = getSettings()) {
  const lead = one('SELECT * FROM leads WHERE id = ?', leadId);
  if (!lead) return null;
  const business = one('SELECT * FROM businesses WHERE id = ?', lead.business_id);
  const signals = all('SELECT * FROM signals WHERE business_id = ?', business.id);
  const contacts = all('SELECT id, email_hash, is_role_account, verify_status FROM contacts WHERE business_id = ?', business.id);
  const icps = all('SELECT * FROM icps');
  const r = computeScore({ business, lead, signals, icps, contacts, settings, history: historicalRates(), suppressed: Boolean(lead.suppressed) });
  const fit = icpFit(business, icps.filter((i) => i.active), lead.distance_mi, signals.filter((s) => s.category === 'inferred_need').map((s) => s.type));
  update('leads', leadId, { score: r.score, class: r.class, score_breakdown: r, icp_id: fit.icp?.id ?? lead.icp_id, value: lead.value || fit.icp?.deal_value || 0, next_action: r.recommendedAction.text, updated_at: now() });
  if (r.class !== lead.class && ['hot', 'warm'].includes(r.class) && settings.notifications.hotLead && !lead.is_demo) {
    insert('notifications', { type: 'lead_promoted', title: `${business.name} is now ${r.class.toUpperCase()} (${r.score})`, body: r.why.join(' · '), lead_id: leadId });
  }
  return r;
}

export function rescoreAll() {
  const settings = getSettings();
  const ids = all('SELECT id FROM leads');
  for (const { id } of ids) rescoreLead(id, settings);
  return ids.length;
}
