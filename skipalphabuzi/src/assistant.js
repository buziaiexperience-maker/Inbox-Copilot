// Natural-language sales assistant. Read-only tools run immediately; consequential actions
// (approving/sending outreach, bulk stage moves) are returned as a pending action the user
// must confirm. Uses Claude tool-use when configured, otherwise a rules parser that covers
// the documented example requests.
import crypto from 'node:crypto';
import { all, one, insert, run, J, now, getSettings } from './db.js';
import { aiAvailable } from './config.js';
import { agentLoop } from './ai.js';
import { bbox, haversineMi, resolveZip, RADIUS_OPTIONS } from './geo.js';
import { INDUSTRY_KEYS, matchIndustry, industryLabel } from './industries.js';
import { SIGNAL_TYPES } from './signals.js';
import { discover } from './discovery.js';
import { runAgent } from './agents.js';
import { approveOutreach, markSent } from './outreach.js';
import { dashboard } from './analytics.js';
import { stalledLeads, moveStage, STAGE_KEYS } from './pipeline.js';
import { insights } from './learning.js';
import { checkSlas } from './sla.js';
import { attribution, calibration, lostReasons, stageFlow, DIMENSIONS } from './revenue.js';

export const NEED_GROUPS = {
  outdated_website: ['website_outdated', 'website_not_mobile', 'website_no_https', 'outdated_tech', 'website_slow', 'website_missing'],
  ai_automation: ['hiring', 'operational_challenge', 'no_online_booking', 'expansion', 'new_location'],
  recently_opened: ['new_registration', 'new_location']
};

export async function searchLeads(p = {}) {
  const w = ['1=1'], params = [];
  let center = null;
  if (p.zip) { center = await resolveZip(p.zip); if (!center) return { error: `Could not resolve ZIP ${p.zip}` }; }
  const radius = Number(p.radius_mi) || (center ? 25 : null);
  if (center) { const bb = bbox(center, radius); w.push('b.lat BETWEEN ? AND ? AND b.lng BETWEEN ? AND ?'); params.push(bb.minLat, bb.maxLat, bb.minLng, bb.maxLng); }
  if (p.industry) { w.push('b.industry = ?'); params.push(p.industry); }
  if (p.classes?.length) { w.push(`l.class IN (${p.classes.map(() => '?').join(',')})`); params.push(...p.classes); }
  if (p.min_score) { w.push('l.score >= ?'); params.push(Number(p.min_score)); }
  if (p.stage) { w.push('l.stage = ?'); params.push(p.stage); }
  if (p.territory_id) { w.push('l.territory_id = ?'); params.push(Number(p.territory_id)); }
  const types = [...(p.signal_types || []), ...(p.need_group ? NEED_GROUPS[p.need_group] || [] : [])];
  if (types.length) {
    const since = p.signal_within_days ? new Date(Date.now() - p.signal_within_days * 86400e3).toISOString() : '0000';
    w.push(`EXISTS (SELECT 1 FROM signals s WHERE s.business_id = b.id AND s.type IN (${types.map(() => '?').join(',')}) AND s.observed_at >= ?)`);
    params.push(...types, since);
  }
  if (!p.include_suppressed) w.push('l.suppressed = 0');
  let rows = all(`SELECT l.id, l.score, l.class, l.stage, l.next_action, l.is_demo, l.value, l.owner_id, b.name, b.status, b.status_reason, b.industry, b.subindustry, b.city, b.zip, b.lat, b.lng, b.website,
      (SELECT group_concat(s.title, ' | ') FROM signals s WHERE s.business_id = b.id ORDER BY s.observed_at DESC) AS signals
    FROM leads l JOIN businesses b ON b.id = l.business_id WHERE ${w.join(' AND ')}`, ...params);
  if (center) rows = rows.map((r) => ({ ...r, distance_mi: r.lat != null ? Math.round(haversineMi(center, r) * 10) / 10 : null })).filter((r) => r.distance_mi != null && r.distance_mi <= radius);
  rows.sort(p.sort === 'distance' && center ? (a, b) => a.distance_mi - b.distance_mi : (a, b) => b.score - a.score);
  const limit = Math.min(p.max || 200, Number(p.limit) || 25);
  return { total: rows.length, center: center ? { zip: center.zip, lat: center.lat, lng: center.lng, radius_mi: radius } : null,
    leads: rows.slice(0, limit).map(({ lat, lng, signals, ...r }) => ({ ...r, industry: industryLabel(r.industry), signals: (signals || '').split(' | ').filter(Boolean).slice(0, 3) })) };
}

export function followupsNeeded() {
  const stalled = stalledLeads();
  const replies = all(`SELECT o.lead_id AS id, b.name, o.response, o.response_at FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id
    WHERE o.response IN ('positive','neutral') AND l.stage IN ('warm','engaged') AND o.response_at >= ? ORDER BY o.response_at DESC`, new Date(Date.now() - 14 * 86400e3).toISOString());
  const intent = all(`SELECT l.id, b.name, s.title, s.observed_at FROM signals s JOIN businesses b ON b.id = s.business_id JOIN leads l ON l.business_id = b.id
    WHERE s.category = 'verified_intent' AND s.observed_at >= ? AND l.stage NOT IN ('meeting','proposal','negotiation','won','lost') AND l.suppressed = 0 ORDER BY s.observed_at DESC`, new Date(Date.now() - 14 * 86400e3).toISOString());
  const tasks = all(`SELECT t.id, t.title, t.due_at, t.lead_id FROM tasks t WHERE t.done_at IS NULL AND t.due_at <= ? ORDER BY t.due_at`, new Date(Date.now() + 86400e3).toISOString());
  checkSlas();
  const responseDeadlines = all(`SELECT r.lead_id AS id, b.name, r.signal_title, r.due_at, r.status FROM response_slas r JOIN leads l ON l.id = r.lead_id JOIN businesses b ON b.id = l.business_id
    WHERE r.status IN ('open','breached') ORDER BY r.due_at`);
  return { responseDeadlines: responseDeadlines.slice(0, 20), verifiedIntentAwaitingResponse: intent.slice(0, 20), repliesAwaitingFollowUp: replies.slice(0, 20), stalled: stalled.slice(0, 20), tasksDue: tasks.slice(0, 20) };
}

export function nextBestActions(limit = 15) {
  return all(`SELECT l.id, b.name, l.class, l.score, l.stage, l.next_action FROM leads l JOIN businesses b ON b.id = l.business_id
    WHERE l.stage NOT IN ('won','lost') AND l.suppressed = 0 ORDER BY CASE l.class WHEN 'hot' THEN 0 WHEN 'warm' THEN 1 WHEN 'cold' THEN 2 ELSE 3 END, l.score DESC LIMIT ?`, limit);
}

export function weeklyReport() {
  const from = new Date(Date.now() - 7 * 86400e3).toISOString();
  const d = dashboard({ from });
  const all7 = dashboard({});
  return {
    period: `${from.slice(0, 10)} → ${now().slice(0, 10)}`, includesDemo: all7.includesDemo,
    discovered: d.kpis.totalLeads, qualified: d.kpis.qualified, hotWarmNow: all7.kpis.hot + all7.kpis.warm,
    outreachSent: d.kpis.outreachSent, responseRate: d.kpis.responseRate, meetings: d.kpis.meetings,
    won: d.kpis.won, revenue: d.kpis.revenue, pipelineValue: all7.kpis.pipelineValue, weightedPipeline: all7.kpis.weightedPipeline,
    topIndustries: all7.byIndustry.slice(0, 5).map((i) => ({ industry: i.label, leads: i.leads, winRate: i.winRate })),
    stalled: all7.stalled.length, insights: insights().map((i) => i.text)
  };
}

export function conversionByIndustry() {
  return dashboard({}).byIndustry.map((i) => ({ industry: i.label, leads: i.leads, qualified: i.qualified, won: i.won, lost: i.lost, winRate: i.winRate, revenue: i.revenue }))
    .sort((a, b) => (b.winRate ?? -1) - (a.winRate ?? -1));
}

// --- pending (confirm-first) actions ---
export function proposeAction(userId, action, params, summary) {
  const id = crypto.randomBytes(9).toString('base64url');
  insert('pending_actions', { id, user_id: userId, action, params, summary, expires_at: new Date(Date.now() + 15 * 60e3).toISOString() });
  return { id, action, summary, requiresConfirmation: true };
}
export async function confirmAction(id, user) {
  const a = one('SELECT * FROM pending_actions WHERE id = ? AND user_id = ?', id, user.id);
  if (!a || a.status !== 'pending') throw new Error('No such pending action');
  if (a.expires_at < now()) throw new Error('This confirmation expired — ask again');
  run(`UPDATE pending_actions SET status = 'confirmed' WHERE id = ?`, id);
  const p = J(a.params, {});
  if (a.action === 'approve_outreach') {
    const results = [];
    for (const oid of p.outreach_ids) {
      try { const o = await approveOutreach(oid, user); results.push({ id: oid, status: o.status }); if (o.is_demo && o.status === 'approved') markSent(oid, { actor: user.email }); }
      catch (e) { results.push({ id: oid, error: e.message }); }
    }
    return { done: true, results };
  }
  if (a.action === 'move_stage') {
    for (const lid of p.lead_ids) moveStage(lid, p.stage, { actor: user.email, reason: p.reason });
    return { done: true, moved: p.lead_ids.length };
  }
  throw new Error('Unknown action');
}

const TOOLS = [
  { name: 'search_leads', description: 'Search discovered prospects in the database. Use need_group for "outdated websites" (outdated_website), "may benefit from AI automation" (ai_automation), "recently opened" (recently_opened).',
    input_schema: { type: 'object', properties: { industry: { type: 'string', enum: INDUSTRY_KEYS }, zip: { type: 'string' }, radius_mi: { type: 'number', enum: RADIUS_OPTIONS }, classes: { type: 'array', items: { type: 'string', enum: ['hot', 'warm', 'cold', 'low'] } }, min_score: { type: 'number' }, stage: { type: 'string', enum: STAGE_KEYS }, need_group: { type: 'string', enum: Object.keys(NEED_GROUPS) }, signal_types: { type: 'array', items: { type: 'string', enum: Object.keys(SIGNAL_TYPES) } }, signal_within_days: { type: 'number' }, territory_id: { type: 'number' }, limit: { type: 'number' }, sort: { type: 'string', enum: ['score', 'distance'] } } } },
  { name: 'discover_businesses', description: 'Run the discovery engine for an area to find NEW businesses (uses data providers). Use when search_leads returns too few.',
    input_schema: { type: 'object', properties: { zip: { type: 'string' }, radius_mi: { type: 'number', enum: RADIUS_OPTIONS }, industry: { type: 'string', enum: INDUSTRY_KEYS }, target: { type: 'number' } }, required: ['zip'] } },
  { name: 'draft_outreach', description: 'Draft personalized outreach for leads into the approval queue (nothing is sent).', input_schema: { type: 'object', properties: { lead_ids: { type: 'array', items: { type: 'number' } }, limit: { type: 'number' } } } },
  { name: 'request_send_outreach', description: 'Ask the user to confirm approving/sending drafted outreach. Never assume confirmation.', input_schema: { type: 'object', properties: { outreach_ids: { type: 'array', items: { type: 'number' } } }, required: ['outreach_ids'] } },
  { name: 'request_move_stage', description: 'Ask the user to confirm moving leads to a pipeline stage.', input_schema: { type: 'object', properties: { lead_ids: { type: 'array', items: { type: 'number' } }, stage: { type: 'string', enum: STAGE_KEYS }, reason: { type: 'string' } }, required: ['lead_ids', 'stage'] } },
  { name: 'conversion_by_industry', description: 'Win rates and revenue by industry.', input_schema: { type: 'object', properties: {} } },
  { name: 'followups_needed', description: 'Opportunities requiring immediate follow-up.', input_schema: { type: 'object', properties: {} } },
  { name: 'next_best_actions', description: 'Recommended next action for top opportunities.', input_schema: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'weekly_report', description: 'Weekly sales performance report.', input_schema: { type: 'object', properties: {} } },
  { name: 'pending_approvals', description: 'Outreach drafts waiting for approval.', input_schema: { type: 'object', properties: {} } },
  { name: 'revenue_attribution', description: 'Revenue, wins, win rate and cost per won deal grouped by a dimension.', input_schema: { type: 'object', properties: { dimension: { type: 'string', enum: Object.keys(DIMENSIONS) } } } },
  { name: 'score_calibration', description: 'How well lead scores at qualification predicted wins (accuracy, win rate per score band).', input_schema: { type: 'object', properties: {} } },
  { name: 'lost_reasons', description: 'Why deals were lost, with counts and a recommendation.', input_schema: { type: 'object', properties: {} } },
  { name: 'stage_flow', description: 'Stage-to-stage conversion and time in stage; identifies where deals stall.', input_schema: { type: 'object', properties: {} } }
];

// Tools that change data or spend provider money need at least the rep role, exactly like
// the equivalent API routes (POST /api/discover, /api/leads/:id/outreach, stage moves).
const ROLE_RANK = { viewer: 0, rep: 1, manager: 2, admin: 3 };
export const REP_TOOLS = new Set(['discover_businesses', 'draft_outreach', 'request_send_outreach', 'request_move_stage']);
const canUse = (user, name) => !REP_TOOLS.has(name) || (ROLE_RANK[user?.role] ?? -1) >= ROLE_RANK.rep;

function execFor(user, collected) {
  return async (name, input) => {
    if (!canUse(user, name)) return { error: `Your role (${user?.role || 'unknown'}) can only view data. Ask a rep or manager to ${name === 'discover_businesses' ? 'run discovery' : name === 'draft_outreach' ? 'draft outreach' : 'make that change'}.`, forbidden: true };
    let r;
    switch (name) {
      case 'search_leads': r = await searchLeads(input); collected.push({ type: 'leads', title: 'Prospects', data: r }); return { total: r.total, leads: r.leads.slice(0, 15) };
      case 'discover_businesses': {
        const c = await resolveZip(input.zip); if (!c) return { error: 'Unknown ZIP' };
        r = await discover({ area: { searches: [{ center: c, radiusMi: input.radius_mi || 25 }], center: c, label: `ZIP ${c.zip}`, contains: (b) => haversineMi(c, b) <= (input.radius_mi || 25) }, industries: input.industry ? [input.industry] : [], target: Math.min(100, input.target || 25) });
        const { newLeadIds, ...rest } = r; return rest;
      }
      case 'draft_outreach': {
        const ids = input.lead_ids?.length ? input.lead_ids : null;
        r = await runAgent('outreach', 'assistant', { leadIds: ids, limit: Math.min(20, input.limit || 5) });
        const drafts = all(`SELECT o.id, o.lead_id, o.subject, o.status, b.name FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id WHERE o.id IN (${r.outreachIds.map(() => '?').join(',') || 'NULL'})`, ...r.outreachIds);
        collected.push({ type: 'outreach', title: 'Drafted outreach (awaiting approval)', data: drafts });
        return { drafted: drafts.length, drafts };
      }
      case 'request_send_outreach': {
        const ok = all(`SELECT id FROM outreach WHERE status = 'pending_approval' AND id IN (${input.outreach_ids.map(() => '?').join(',')})`, ...input.outreach_ids).map((x) => x.id);
        if (!ok.length) return { error: 'None of those drafts are pending approval' };
        const pa = proposeAction(user.id, 'approve_outreach', { outreach_ids: ok }, `Approve and send ${ok.length} outreach message(s)`);
        collected.push({ type: 'confirm', data: pa }); return pa;
      }
      case 'request_move_stage': { const pa = proposeAction(user.id, 'move_stage', input, `Move ${input.lead_ids.length} lead(s) to ${input.stage}`); collected.push({ type: 'confirm', data: pa }); return pa; }
      case 'conversion_by_industry': r = conversionByIndustry(); collected.push({ type: 'table', title: 'Conversion by industry', data: r }); return r;
      case 'followups_needed': r = followupsNeeded(); collected.push({ type: 'followups', title: 'Needs follow-up', data: r }); return r;
      case 'next_best_actions': r = nextBestActions(input.limit); collected.push({ type: 'table', title: 'Next best actions', data: r }); return r;
      case 'weekly_report': r = weeklyReport(); collected.push({ type: 'report', title: 'Weekly sales report', data: r }); return r;
      case 'revenue_attribution': { r = attribution({ dimension: input.dimension || 'source' }); const rows = r.rows.slice(0, 12).map((x) => ({ [r.label]: x.key, leads: x.leads, won: x.won, winRate: x.winRate, revenue: x.revenue, costPerWon: x.costPerWon })); collected.push({ type: 'table', title: `Revenue by ${r.label.toLowerCase()}`, data: rows }); return { totals: r.totals, rows }; }
      case 'score_calibration': { r = calibration({ bands: 'decile' }); collected.push({ type: 'table', title: `Score accuracy: ${r.message}`, data: r.bands.filter((b) => b.leads).map((b) => ({ score: b.label, leads: b.leads, closed: b.closed, winRate: b.winRate, meetingRate: b.meetingRate })) }); return r; }
      case 'lost_reasons': { r = lostReasons(); collected.push({ type: 'table', title: `Lost reasons (${r.total} deals)`, data: r.byReason.map((x) => ({ reason: x.label, deals: x.count, share: x.share })) }); return r; }
      case 'stage_flow': { r = stageFlow(); collected.push({ type: 'table', title: `Stage flow${r.bottleneck ? ` — biggest drop-off: ${r.bottleneck.stage}` : ''}`, data: r.stages.filter((x) => x.entered).map((x) => ({ stage: x.stage, entered: x.entered, movedOn: x.advanceRate, medianDays: x.medianDays, now: x.current })) }); return r; }
      case 'pending_approvals': r = all(`SELECT o.id, o.subject, b.name FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id WHERE o.status = 'pending_approval' ORDER BY o.id DESC LIMIT 30`); collected.push({ type: 'outreach', title: 'Pending approval', data: r }); return r;
      default: throw new Error(`Unknown tool ${name}`);
    }
  };
}

/** Rules fallback: maps the documented example requests onto tool calls. */
export function parseCommand(text) {
  const t = text.toLowerCase();
  const zip = (t.match(/\b(\d{5})\b/) || [])[1];
  const radius = Number((t.match(/(\d+)\s*(?:mi|mile)/) || [])[1]) || null;
  const n = Number((t.match(/\b(?:find|identify|show|top|list)\s+(\d{1,3})\b/) || [])[1]) || null;
  const industry = matchIndustry(t);
  if (/(send|approve)\b.*(outreach|email|draft|message)/.test(t)) return [['pending_approvals', {}]];
  if (/(generate|draft|write).*(outreach|email|message)/.test(t)) return [['draft_outreach', { limit: n || 5 }]];
  if (/lost reason|why (did )?we lose|why .*lost|losing deals/.test(t)) return [['lost_reasons', {}]];
  if (/(score|scoring).*(accura|calibrat|predict|work)|calibration/.test(t)) return [['score_calibration', {}]];
  if (/stall|bottleneck|stage conversion|drop.?off|time in stage/.test(t)) return [['stage_flow', {}]];
  if (/revenue by|attribution|cost per (won|deal|customer)|which (source|campaign|territory|variant|rep)|revenue from/.test(t)) {
    const dim = /campaign/.test(t) ? 'campaign' : /variant|message/.test(t) ? 'variant' : /territor/.test(t) ? 'territory' : /industr/.test(t) ? 'industry' : /zip/.test(t) ? 'zip' : /rep|owner/.test(t) ? 'owner' : /icp|profile/.test(t) ? 'icp' : 'source';
    return [['revenue_attribution', { dimension: dim }]];
  }
  if (/(conversion|win) rate|highest conversion|convert best/.test(t)) return [['conversion_by_industry', {}]];
  if (/immediate follow|need.* follow|follow-?up|speed.to.lead|response time|overdue|respond/.test(t)) return [['followups_needed', {}]];
  if (/next best action|recommend.*action/.test(t)) return [['next_best_actions', { limit: n || 15 }]];
  if (/weekly|report/.test(t)) return [['weekly_report', {}]];
  const q = { industry: industry || undefined, zip, radius_mi: radius || (zip ? 25 : undefined), limit: n || 25 };
  if (/outdated|old website|website/.test(t)) q.need_group = 'outdated_website';
  if (/ai automation|automation|automate/.test(t)) q.need_group = 'ai_automation';
  if (/recently opened|new business|newly|just opened/.test(t)) { q.need_group = 'recently_opened'; q.signal_within_days = 120; }
  if (/warm|hot|highest.priority|priority/.test(t)) q.classes = /hot/.test(t) && !/warm/.test(t) ? ['hot'] : ['hot', 'warm'];
  const steps = [['search_leads', q]];
  if (zip && /\b(find|discover|new)\b/.test(t)) steps.unshift(['discover_businesses', { zip, radius_mi: q.radius_mi, industry: industry || undefined, target: n || 25 }]);
  return steps;
}

export async function ask(text, user, history = []) {
  const collected = [];
  const exec = execFor(user, collected);
  text = String(text || '').slice(0, 2000);
  if (aiAvailable()) {
    try {
      const s = getSettings();
      const { text: reply, trace } = await agentLoop({
        system: `You are SkipAlphaBuzi, the sales assistant for ${s.company.name} (sells: ${s.company.offer}). Today is ${now().slice(0, 10)}. Use tools to answer from real data only — never invent businesses, numbers or results. Records with is_demo=1 are synthetic demo data: say so when they appear. Anything that sends messages or changes many records must go through a request_* tool so the user can confirm; never claim something was sent. Be concise; summarize results in a few bullet points.`,
        messages: [...history.slice(-6).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content).slice(0, 2000) })), { role: 'user', content: text }],
        tools: TOOLS.filter((t) => canUse(user, t.name)), exec
      });
      return { text: reply, results: collected, engine: 'claude', trace: trace.map((x) => x.tool) };
    } catch (e) { console.warn('Assistant AI failed, using rules:', e.message); collected.length = 0; }
  }
  const steps = parseCommand(text);
  const notes = [];
  for (const [tool, input] of steps) {
    const r = await exec(tool, input);
    if (r?.forbidden) { notes.push(r.error); continue; }
    if (tool === 'discover_businesses') notes.push(r.error ? `Discovery: ${r.error}` : `Discovery checked ${r.found} listings: ${r.new} new, ${r.duplicates} already known${r.errors?.length ? ` (provider issues: ${r.errors.join('; ')})` : ''}.`);
    if (tool === 'search_leads') notes.push(r.error || `Found ${r.total} matching prospect${r.total === 1 ? '' : 's'}${input.zip ? ` within ${input.radius_mi} mi of ${input.zip}` : ''}${input.industry ? ` in ${industryLabel(input.industry)}` : ''}. ${r.leads?.some((l) => l.is_demo) ? 'Includes DEMO (synthetic) records.' : ''}`);
    if (tool === 'draft_outreach') notes.push(`Drafted ${r.drafted} personalized message(s) into the approval queue. Nothing has been sent.`);
    if (tool === 'pending_approvals') {
      const may = canUse(user, 'request_send_outreach');
      notes.push(!r.length ? 'No drafts are waiting for approval.' : may ? `${r.length} draft(s) are waiting for approval. Confirm below to approve them — sending only happens after you confirm.` : `${r.length} draft(s) are waiting for approval by a rep or manager.`);
      if (r.length && may) await exec('request_send_outreach', { outreach_ids: r.map((x) => x.id) });
    }
    if (tool === 'conversion_by_industry') notes.push(r.some((x) => x.winRate != null) ? 'Win rates by industry (closed deals only):' : 'No closed deals yet, so win rates are not available.');
    if (tool === 'followups_needed') notes.push(`${r.responseDeadlines.filter((x) => x.status === 'breached').length} response deadlines overdue, ${r.responseDeadlines.filter((x) => x.status === 'open').length} running. ${r.verifiedIntentAwaitingResponse.length} intent signals awaiting response, ${r.repliesAwaitingFollowUp.length} replies to follow up, ${r.stalled.length} stalled deals, ${r.tasksDue.length} tasks due.`);
    if (tool === 'next_best_actions') notes.push('Recommended next action per open opportunity, highest priority first:');
    if (tool === 'weekly_report') notes.push('Here is the last 7 days:');
    if (tool === 'revenue_attribution') notes.push(`${r.totals.won} won deals, ${r.totals.revenue.toLocaleString()} in revenue${r.totals.costPerWon != null ? `, ${r.totals.costPerWon} cost per won deal` : ''}. Breakdown:`);
    if (tool === 'score_calibration') notes.push(r.message);
    if (tool === 'lost_reasons') notes.push(r.total ? `${r.total} lost deals.${r.recommendation ? ` ${r.recommendation}` : ''}` : 'No lost deals recorded yet.');
    if (tool === 'stage_flow') notes.push(r.bottleneck ? `The biggest drop-off is after "${r.bottleneck.stage}": only ${r.bottleneck.advanceRate}% move on.` : 'Not enough stage history yet to find a bottleneck.');
  }
  return { text: notes.join('\n'), results: collected, engine: 'rules' };
}
