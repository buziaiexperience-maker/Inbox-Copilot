// 13-stage pipeline, event-driven auto-progression, stalled detection and forecasting.
import { all, getSettings, insert, one, run, update, now } from './db.js';
import { cancelSlas } from './sla.js';
import { recordStageChange, recordSnapshot, normalizeLostReason } from './revenue.js';

export const STAGES = [
  { key: 'new', label: 'Newly discovered', p: 0.01 },
  { key: 'verified', label: 'Data verified', p: 0.02 },
  { key: 'enriched', label: 'Enriched', p: 0.03 },
  { key: 'qualified', label: 'Qualified prospect', p: 0.05 },
  { key: 'outreach', label: 'Outreach initiated', p: 0.07 },
  { key: 'warm', label: 'Warm lead', p: 0.15 },
  { key: 'engaged', label: 'Engaged opportunity', p: 0.25 },
  { key: 'meeting', label: 'Discovery meeting scheduled', p: 0.4 },
  { key: 'proposal', label: 'Proposal submitted', p: 0.55 },
  { key: 'negotiation', label: 'Negotiation', p: 0.75 },
  { key: 'won', label: 'Closed won', p: 1 },
  { key: 'lost', label: 'Closed lost', p: 0 },
  { key: 'nurture', label: 'Long-term nurturing', p: 0.02 }
];
export const STAGE_KEYS = STAGES.map((s) => s.key);
const idx = (k) => STAGE_KEYS.indexOf(k);
export const stageLabel = (k) => STAGES.find((s) => s.key === k)?.label || k;

// Verified events → the stage they justify. Auto-progression only moves forward.
export const EVENT_STAGE = {
  data_verified: 'verified', enriched: 'enriched', qualified: 'qualified', outreach_sent: 'outreach',
  engagement: 'warm', positive_reply: 'engaged', inbound_intent: 'engaged', meeting_booked: 'meeting',
  proposal_sent: 'proposal', declined: 'nurture', unsubscribed: 'nurture'
};

export function logActivity(leadId, type, detail, actor = 'system', isDemo = 0, at) {
  insert('activities', { lead_id: leadId, type, detail, actor, is_demo: isDemo ? 1 : 0, at: at || now() });
  run('UPDATE leads SET last_activity_at = ? WHERE id = ?', at || now(), leadId);
}

/** Apply a verified event. Returns the new stage (or the current one if no move was justified). */
export function applyEvent(leadId, event, { actor = 'system', detail = '' } = {}) {
  const lead = one('SELECT * FROM leads WHERE id = ?', leadId);
  if (!lead) return null;
  const target = EVENT_STAGE[event];
  if (!target) return lead.stage;
  const closed = ['won', 'lost'].includes(lead.stage);
  let move = false;
  if (event === 'unsubscribed') move = !closed; // compliance always wins over a manual lock
  else if (event === 'declined') move = !closed && !lead.stage_locked;
  else if (lead.stage === 'nurture') move = ['engagement', 'positive_reply', 'inbound_intent', 'meeting_booked'].includes(event) && !lead.stage_locked;
  else move = !closed && !lead.stage_locked && idx(target) > idx(lead.stage);
  if (event === 'unsubscribed') update('leads', leadId, { suppressed: 1 });
  if (event === 'unsubscribed' || event === 'declined') cancelSlas(leadId, event);
  if (!move) { logActivity(leadId, event, detail || 'Event recorded (no stage change)', actor, lead.is_demo); return lead.stage; }
  update('leads', leadId, { stage: target, stage_changed_at: now(), updated_at: now() });
  recordStageChange(leadId, lead.stage, target, { actor, auto: true, isDemo: lead.is_demo });
  // Freeze the score at qualification (and at first outreach as a fallback) for calibration.
  if (target === 'qualified') recordSnapshot(leadId, 'qualified');
  if (target === 'outreach') recordSnapshot(leadId, 'first_outreach');
  logActivity(leadId, 'stage_change', `${stageLabel(lead.stage)} → ${stageLabel(target)} (auto: ${event.replace(/_/g, ' ')})${detail ? ` — ${detail}` : ''}`, actor, lead.is_demo);
  return target;
}

/** Manual drag-and-drop move. Locks the lead against automatic moves until cleared. */
export function moveStage(leadId, stage, { actor, reason, reasonCode, value, lock = true } = {}) {
  if (!STAGE_KEYS.includes(stage)) throw new Error(`Unknown stage ${stage}`);
  const lead = one('SELECT * FROM leads WHERE id = ?', leadId);
  if (!lead) throw new Error('Lead not found');
  const lost = stage === 'lost' ? normalizeLostReason(reasonCode, reason) : null;
  if (stage === 'lost' && !lost) throw new Error('A lost reason is required when closing a deal as lost');
  if (stage === 'lost') reason = lost.text;
  const closing = ['won', 'lost'].includes(stage);
  update('leads', leadId, {
    stage, stage_locked: lock && !closing ? 1 : 0, stage_changed_at: now(), updated_at: now(),
    lost_reason: stage === 'lost' ? reason : lead.lost_reason, lost_reason_code: stage === 'lost' ? lost.code : lead.lost_reason_code, closed_at: closing ? now() : null,
    value: value != null ? Number(value) : undefined
  });
  if (closing) cancelSlas(leadId, `closed ${stage}`);
  if (stage !== lead.stage) recordStageChange(leadId, lead.stage, stage, { actor: actor || 'user', isDemo: lead.is_demo });
  if (stage === 'qualified') recordSnapshot(leadId, 'qualified');
  logActivity(leadId, 'stage_change', `${stageLabel(lead.stage)} → ${stageLabel(stage)} (manual${reason ? `: ${reason}` : ''})`, actor || 'user', lead.is_demo);
  return one('SELECT * FROM leads WHERE id = ?', leadId);
}

/** Leads sitting in an active stage longer than the configured limit. */
export function stalledLeads(settings = getSettings()) {
  const lim = settings.pipeline.stalledDays;
  const active = ['qualified', 'outreach', 'warm', 'engaged', 'meeting', 'proposal', 'negotiation'];
  return all(`SELECT l.id, l.stage, l.value, l.is_demo, l.stage_changed_at, l.last_activity_at, b.name FROM leads l JOIN businesses b ON b.id = l.business_id
      WHERE l.stage IN (${active.map(() => '?').join(',')}) AND l.suppressed = 0`, ...active)
    .map((l) => {
      const last = Math.max(new Date(l.stage_changed_at).getTime(), new Date(l.last_activity_at || 0).getTime());
      const days = (Date.now() - last) / 86400e3;
      return { ...l, idleDays: Math.floor(days), limit: lim[l.stage] ?? lim.default };
    })
    .filter((l) => l.idleDays >= l.limit)
    .sort((a, b) => b.value - a.value || b.idleDays - a.idleDays);
}

export function forecast() {
  const rows = all(`SELECT stage, COUNT(*) n, SUM(value) v FROM leads WHERE suppressed = 0 GROUP BY stage`);
  const by = Object.fromEntries(rows.map((r) => [r.stage, r]));
  const stages = STAGES.map((s) => ({ ...s, count: by[s.key]?.n || 0, value: by[s.key]?.v || 0, weighted: (by[s.key]?.v || 0) * s.p }));
  const open = stages.filter((s) => !['won', 'lost'].includes(s.key));
  return { stages, openValue: open.reduce((a, s) => a + s.value, 0), weightedValue: Math.round(open.reduce((a, s) => a + s.weighted, 0)) };
}
