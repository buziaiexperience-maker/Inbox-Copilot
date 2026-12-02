// Agent orchestrator. Each specialized agent has one responsibility, runs on a schedule or
// on demand, and logs every run (items, duration, errors) for the "AI agent performance" view.
// Agents never send messages: outreach agents only draft into the approval queue.
import { all, getSettings, insert, J, one, now, update, saveSetting } from './db.js';
import { config } from './config.js';
import { discover } from './discovery.js';
import { classify } from './industries.js';
import { enrichBusiness } from './enrich.js';
import { rescoreLead } from './scoring.js';
import { applyEvent, logActivity, stalledLeads } from './pipeline.js';
import { draftOutreach, runSequences } from './outreach.js';
import { recordSignal } from './signals.js';
import { gridClusters } from './geo.js';
import { insights, abResults } from './learning.js';
import { markResponded } from './sla.js';
import { verifyStaleContacts, checkCircuit } from './deliverability.js';
import { qualityReport } from './dataquality.js';
import { calibration } from './revenue.js';

export async function agentRun(agent, trigger, input, fn) {
  const t0 = Date.now();
  const id = insert('agent_runs', { agent, trigger, input: input || {}, status: 'running', is_demo: config.demo ? 1 : 0 });
  try {
    const out = await fn();
    update('agent_runs', id, { status: 'ok', summary: out, items: out?.items ?? 0, ms: Date.now() - t0 });
    return { runId: id, ...out };
  } catch (e) {
    update('agent_runs', id, { status: 'error', error: e.message, ms: Date.now() - t0 });
    throw e;
  }
}

export const AGENTS = {
  discovery: {
    label: 'Lead discovery', does: 'Searches enabled providers inside each auto-discover territory until the daily quality target is met.',
    run: async ({ territoryId } = {}) => {
      const ts = territoryId ? [one('SELECT * FROM territories WHERE id = ?', territoryId)] : all('SELECT * FROM territories WHERE auto_discover = 1');
      const results = [];
      for (const t of ts.filter(Boolean)) {
        try { const r = await discover({ territory: t }); results.push({ territory: t.name, ...r, newLeadIds: undefined }); }
        catch (e) { results.push({ territory: t.name, error: e.message }); }
      }
      const items = results.reduce((s, r) => s + (r.new || 0), 0);
      const hot = all(`SELECT l.id, b.name, l.score FROM leads l JOIN businesses b ON b.id = l.business_id WHERE l.class = 'hot' AND l.created_at >= ? AND l.is_demo = 0`, new Date(Date.now() - 3600e3).toISOString());
      for (const h of hot) insert('notifications', { type: 'hot_lead', title: `High-intent prospect discovered: ${h.name} (${h.score})`, lead_id: h.id });
      return { items, results };
    }
  },
  geo_research: {
    label: 'Geographic research', does: 'Finds high-opportunity clusters and underserved ZIPs from current lead density and scores.',
    run: async () => {
      const pts = all('SELECT l.id, l.score, b.lat, b.lng FROM leads l JOIN businesses b ON b.id = l.business_id WHERE l.suppressed = 0').map((p) => ({ ...p, weight: p.score }));
      const clusters = gridClusters(pts, 2, 3).slice(0, 10);
      return { items: clusters.length, clusters: clusters.map(({ ids, ...c }) => c) };
    }
  },
  classification: {
    label: 'Industry classification', does: 'Re-classifies records whose industry confidence is low using all evidence gathered so far.',
    run: async () => {
      let n = 0;
      for (const b of all(`SELECT * FROM businesses WHERE json_extract(profile, '$.classification.confidence') < 0.7 OR industry IS NULL`)) {
        const c = classify({ name: b.name, description: b.description, naics: b.naics });
        if (c.confidence > (J(b.profile, {}).classification?.confidence || 0)) {
          update('businesses', b.id, { industry: c.industry, subindustry: c.subindustry, naics: c.naics || b.naics, profile: { ...J(b.profile, {}), classification: c } });
          n++;
        }
      }
      return { items: n };
    }
  },
  enrichment: {
    label: 'Prospect enrichment', does: 'Refreshes records older than the refresh interval or past provider cache limits.',
    run: async ({ limit = 50 } = {}) => {
      const days = getSettings().automation.refreshDays;
      const stale = all(`SELECT b.id FROM businesses b WHERE (b.last_enriched_at IS NULL OR b.last_enriched_at < ?) OR (b.cache_expires_at IS NOT NULL AND b.cache_expires_at < ?) LIMIT ?`,
        new Date(Date.now() - days * 86400e3).toISOString(), now(), limit);
      for (const { id } of stale) await enrichBusiness(id);
      return { items: stale.length };
    }
  },
  intent: {
    label: 'Buying-intent analysis', does: 'Re-scores every lead against fresh signals (with time decay) and flags new intent.',
    run: async () => {
      const s = getSettings();
      const leads = all('SELECT id, class FROM leads');
      let promoted = 0;
      for (const l of leads) { const r = rescoreLead(l.id, s); if (r && r.class !== l.class && ['hot', 'warm'].includes(r.class)) promoted++; }
      return { items: leads.length, promoted };
    }
  },
  qualification: {
    label: 'Lead qualification', does: 'Moves verified, enriched leads above the qualification score into "Qualified prospect".',
    run: async () => {
      const min = getSettings().scoring.qualifiedMin;
      const ls = all(`SELECT id FROM leads WHERE stage IN ('new','verified','enriched') AND score >= ? AND suppressed = 0`, min);
      for (const l of ls) applyEvent(l.id, 'qualified', { actor: 'agent:qualification' });
      return { items: ls.length };
    }
  },
  outreach: {
    label: 'Personalized outreach', does: 'Drafts first-touch messages for the best qualified leads — into the approval queue, never sent automatically.',
    run: async ({ limit = 10, campaignId = null, leadIds = null } = {}) => {
      const ids = leadIds || all(`SELECT l.id FROM leads l WHERE l.stage = 'qualified' AND l.suppressed = 0
        AND NOT EXISTS (SELECT 1 FROM outreach o WHERE o.lead_id = l.id) ORDER BY l.score DESC LIMIT ?`, limit).map((r) => r.id);
      const out = [];
      for (const id of ids) { try { out.push((await draftOutreach(id, { campaignId })).id); } catch { /* skip suppressed/missing */ } }
      return { items: out.length, outreachIds: out };
    }
  },
  follow_up: {
    label: 'Follow-up management', does: 'Drafts due follow-ups and raises stalled-opportunity alerts.',
    run: async () => {
      const seq = await runSequences();
      const stalled = stalledLeads();
      for (const l of stalled.filter((x) => !x.is_demo).slice(0, 20))
        if (!one(`SELECT 1 FROM notifications WHERE type = 'stalled' AND lead_id = ? AND created_at >= ?`, l.id, new Date(Date.now() - 86400e3).toISOString()))
          insert('notifications', { type: 'stalled', title: `Stalled: ${l.name} idle ${l.idleDays}d in ${l.stage}`, lead_id: l.id });
      return { items: seq.drafted + stalled.length, followUpsDrafted: seq.drafted, stalled: stalled.length };
    }
  },
  scheduling: {
    label: 'Appointment scheduling', does: 'Creates booking tasks for engaged leads without a meeting and records confirmed bookings.',
    run: async () => {
      const ls = all(`SELECT l.id, b.name FROM leads l JOIN businesses b ON b.id = l.business_id WHERE l.stage = 'engaged'
        AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.lead_id = l.id AND t.title LIKE 'Send booking link%' AND t.done_at IS NULL)`);
      for (const l of ls) insert('tasks', { lead_id: l.id, title: `Send booking link to ${l.name}`, due_at: new Date(Date.now() + 86400e3).toISOString() });
      return { items: ls.length };
    }
  },
  data_quality: {
    label: 'Data quality & deliverability', does: 'Re-verifies stale emails, rescores record quality, flags businesses that may have closed, and checks sending health.',
    run: async () => {
      const verified = await verifyStaleContacts({ limit: 150 });
      const report = qualityReport();
      const breaker = checkCircuit();
      return { items: verified.checked, verified, averageQuality: report.averageScore, possiblyClosed: report.issues.possibly_closed.count, sendingPaused: breaker.paused };
    }
  },
  conversion: {
    label: 'Conversion optimization', does: 'Learns from wins, losses and replies; reports A/B winners and targeting insights.',
    run: async () => {
      const i = insights();
      // Alert managers (at most weekly) when scores stop separating wins from losses.
      const cal = calibration({ demo: 'exclude' });
      const s = getSettings();
      if (['inverted', 'weak'].includes(cal.status) && (!s.revenue.lastAlertAt || Date.now() - new Date(s.revenue.lastAlertAt).getTime() > 7 * 86400e3)) {
        for (const u of all(`SELECT id FROM users WHERE role IN ('admin','manager')`)) insert('notifications', { type: 'calibration', title: 'Lead scores are not predicting wins well', body: cal.message, user_id: u.id });
        saveSetting('revenue', { ...s.revenue, lastAlertAt: now() });
      }
      return { items: i.length, insights: i, ab: abResults().length, calibration: cal.status };
    }
  }
};

export const runAgent = (name, trigger = 'manual', input = {}) => {
  const a = AGENTS[name];
  if (!a) throw new Error(`Unknown agent ${name}`);
  return agentRun(name, trigger, input, () => a.run(input));
};

/** Booking (from a calendar webhook, inbound scheduler or manual entry). */
export function bookMeeting(leadId, { at, actor = 'user', source = 'manual' }) {
  const lead = one('SELECT * FROM leads WHERE id = ?', leadId);
  if (!lead) throw new Error('Lead not found');
  // Booked by the prospect (form/calendar) → starts a confirm-the-booking clock.
  // Booked by our team → that *is* a response, so it stops any running clock instead.
  const byProspect = ['prospect', 'calendar'].includes(actor);
  if (!byProspect) markResponded(leadId, { channel: 'meeting', actor });
  recordSignal(lead.business_id, { type: 'appointment_booked', title: `Discovery meeting booked for ${String(at).slice(0, 16).replace('T', ' ')}`, source, verification: 'verified', isDemo: lead.is_demo, observedAt: now(), startSla: byProspect });
  applyEvent(leadId, 'meeting_booked', { actor, detail: at });
  insert('tasks', { lead_id: leadId, title: 'Prepare discovery meeting agenda', due_at: at });
  logActivity(leadId, 'meeting_booked', `Meeting on ${at}`, actor, lead.is_demo);
  return rescoreLead(leadId);
}
