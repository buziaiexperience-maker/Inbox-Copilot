// Buying-signal taxonomy. Every signal carries a category that decides how it can affect a
// lead's classification:
//   verified_intent – the business itself asked for something (form, booking, RFP, request).
//   engagement      – the business responded to us (reply, click, visit with consent, past customer).
//   trigger_event   – an observable change (new registration, funding, hiring, new location).
//   inferred_need   – our own inference from public evidence (outdated website, no booking).
// Only verified_intent and engagement can make a lead warm or hot (see scoring.js).
import { all, insert, one, run } from './db.js';
import { startSla } from './sla.js';

export const SIGNAL_TYPES = {
  // verified intent
  consultation_request: { category: 'verified_intent', label: 'Consultation request', baseConfidence: 0.95 },
  appointment_booked: { category: 'verified_intent', label: 'Appointment booked', baseConfidence: 0.98 },
  inbound_form: { category: 'verified_intent', label: 'Inbound form submission', baseConfidence: 0.85 },
  procurement: { category: 'verified_intent', label: 'Procurement / RFP posted', baseConfidence: 0.8 },
  recommendation_request: { category: 'verified_intent', label: 'Public request for recommendations', baseConfidence: 0.7 },
  // engagement
  email_reply_positive: { category: 'engagement', label: 'Positive reply to outreach', baseConfidence: 0.9 },
  email_reply_neutral: { category: 'engagement', label: 'Reply to outreach', baseConfidence: 0.6 },
  campaign_click: { category: 'engagement', label: 'Clicked a campaign link', baseConfidence: 0.5 },
  website_visit: { category: 'engagement', label: 'Identified website visit (consented)', baseConfidence: 0.5 },
  resource_download: { category: 'engagement', label: 'Downloaded a resource', baseConfidence: 0.65 },
  assessment_completed: { category: 'engagement', label: 'Completed business assessment', baseConfidence: 0.75 },
  newsletter_signup: { category: 'engagement', label: 'Newsletter signup', baseConfidence: 0.45 },
  previous_customer: { category: 'engagement', label: 'Previous customer', baseConfidence: 0.8 },
  // trigger events
  new_registration: { category: 'trigger_event', label: 'New business registration', baseConfidence: 0.9 },
  funding: { category: 'trigger_event', label: 'Funding announcement', baseConfidence: 0.85 },
  expansion: { category: 'trigger_event', label: 'Expansion announcement', baseConfidence: 0.75 },
  hiring: { category: 'trigger_event', label: 'Hiring activity', baseConfidence: 0.75 },
  new_location: { category: 'trigger_event', label: 'New location', baseConfidence: 0.8 },
  relocation: { category: 'trigger_event', label: 'Relocation', baseConfidence: 0.75 },
  leadership_change: { category: 'trigger_event', label: 'Leadership change', baseConfidence: 0.7 },
  // inferred needs
  website_missing: { category: 'inferred_need', label: 'No website found', baseConfidence: 0.6 },
  website_outdated: { category: 'inferred_need', label: 'Outdated website', baseConfidence: 0.6 },
  website_not_mobile: { category: 'inferred_need', label: 'Website not mobile-friendly', baseConfidence: 0.7 },
  website_no_https: { category: 'inferred_need', label: 'Website lacks HTTPS', baseConfidence: 0.9 },
  website_slow: { category: 'inferred_need', label: 'Slow website', baseConfidence: 0.5 },
  no_online_booking: { category: 'inferred_need', label: 'No online booking or contact form', baseConfidence: 0.5 },
  outdated_tech: { category: 'inferred_need', label: 'Outdated technology stack', baseConfidence: 0.55 },
  operational_challenge: { category: 'inferred_need', label: 'Publicly advertised operational challenge', baseConfidence: 0.6 }
};

export const CATEGORY_LABELS = {
  verified_intent: 'Verified intent', engagement: 'Engagement', trigger_event: 'Trigger event', inferred_need: 'Inferred need'
};

/**
 * Record a signal. Requires a source; refuses unknown types. Idempotent per (business, type, title).
 * verification: 'verified' (first-party or provider-confirmed), 'reported' (third-party source), 'inferred' (our analysis).
 */
export function recordSignal(businessId, s) {
  const t = SIGNAL_TYPES[s.type];
  if (!t) throw new Error(`Unknown signal type: ${s.type}`);
  if (!s.source) throw new Error('Signals need a source reference');
  const verification = s.verification || (t.category === 'inferred_need' ? 'inferred' : 'reported');
  const title = s.title || t.label;
  const existing = one('SELECT id FROM signals WHERE business_id = ? AND type = ? AND title = ?', businessId, s.type, title);
  const row = {
    detail: s.detail || '', source: s.source, source_url: s.sourceUrl || null,
    observed_at: s.observedAt || new Date().toISOString(),
    confidence: Math.max(0, Math.min(1, s.confidence ?? t.baseConfidence)), verification
  };
  if (existing) {
    run('UPDATE signals SET detail = ?, source = ?, source_url = ?, observed_at = ?, confidence = ?, verification = ? WHERE id = ?',
      row.detail, row.source, row.source_url, row.observed_at, row.confidence, row.verification, existing.id);
    return { id: existing.id, created: false };
  }
  const id = insert('signals', { business_id: businessId, type: s.type, category: t.category, title, ...row, is_demo: s.isDemo ? 1 : 0 });
  // Fresh intent/engagement starts a speed-to-lead response clock (see sla.js).
  if (s.startSla !== false && ['verified_intent', 'engagement'].includes(t.category)) startSla(businessId, { ...s, title, observedAt: row.observed_at }, id);
  return { id, created: true, category: t.category };
}

export const signalsFor = (businessId) => all('SELECT * FROM signals WHERE business_id = ? ORDER BY observed_at DESC', businessId);
