// Closed-loop revenue: score snapshots, stage history, lost-reason taxonomy, attribution,
// score calibration, stage flow, and a scoring model trained on your own closed deals.
//
// Calibration uses the score a lead had when it was QUALIFIED (a snapshot), not today's score:
// today's score already includes replies and meetings, which would make the score look far
// more predictive than it really was.
import { all, one, insert, run, getSettings, saveSetting, J, now } from './db.js';

const DAY = 86400e3;
export const LOST_REASONS = {
  price: 'Price or budget', timing: 'Timing — not now', competitor: 'Chose a competitor', no_response: 'Went silent / no response',
  bad_fit: 'Not a fit for our offer', in_house: 'Doing it in-house', no_decision: 'No decision / kept status quo', other: 'Other'
};
export const FUNNEL = ['new', 'verified', 'enriched', 'qualified', 'outreach', 'warm', 'engaged', 'meeting', 'proposal', 'negotiation', 'won'];
const FI = Object.fromEntries(FUNNEL.map((k, i) => [k, i]));
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const demoClause = (demo, col = 'l.is_demo') => (demo === 'exclude' ? `AND ${col} = 0` : demo === 'only' ? `AND ${col} = 1` : '');

// ---------- recording ----------
export function recordStageChange(leadId, from, to, { actor = 'system', auto = false, at = now(), isDemo = 0 } = {}) {
  insert('stage_history', { lead_id: leadId, from_stage: from, to_stage: to, actor, auto: auto ? 1 : 0, at, is_demo: isDemo ? 1 : 0 });
}

/** Freeze the score as it stands at a decision point (first one per event is kept). */
export function recordSnapshot(leadId, event) {
  if (one('SELECT 1 FROM score_snapshots WHERE lead_id = ? AND event = ?', leadId, event)) return null;
  const l = one('SELECT score, class, score_breakdown, is_demo FROM leads WHERE id = ?', leadId);
  if (!l) return null;
  const factors = Object.fromEntries((J(l.score_breakdown, {}).factors || []).map((f) => [f.key, f.value]));
  return insert('score_snapshots', { lead_id: leadId, event, score: l.score, class: l.class, factors, is_demo: l.is_demo });
}

/** One-time backfill of stage history from older activity logs. */
export function backfillStageHistory() {
  if (one('SELECT 1 FROM stage_history LIMIT 1')) return 0;
  const LABELS = { 'Newly discovered': 'new', 'Data verified': 'verified', Enriched: 'enriched', 'Qualified prospect': 'qualified', 'Outreach initiated': 'outreach', 'Warm lead': 'warm', 'Engaged opportunity': 'engaged', 'Discovery meeting scheduled': 'meeting', 'Proposal submitted': 'proposal', Negotiation: 'negotiation', 'Closed won': 'won', 'Closed lost': 'lost', 'Long-term nurturing': 'nurture' };
  let n = 0;
  for (const l of all('SELECT id, created_at, is_demo FROM leads')) { recordStageChange(l.id, null, 'new', { at: l.created_at, isDemo: l.is_demo }); n++; }
  for (const a of all(`SELECT lead_id, detail, actor, at, is_demo FROM activities WHERE type = 'stage_change' ORDER BY at, id`)) {
    const m = a.detail.match(/^(.+?) → (.+?) \((auto|manual)/);
    if (m && LABELS[m[1]] && LABELS[m[2]]) { recordStageChange(a.lead_id, LABELS[m[1]], LABELS[m[2]], { actor: a.actor, auto: m[3] === 'auto', at: a.at, isDemo: a.is_demo }); n++; }
  }
  return n;
}

// ---------- outcomes ----------
/** Closed and in-flight leads with their score at qualification (when recorded). */
function outcomeRows(demo) {
  return all(`SELECT l.id, l.stage, l.value, l.created_at, l.closed_at, l.lost_reason, l.lost_reason_code, l.source, l.owner_id, l.icp_id, l.territory_id, l.is_demo,
      b.industry, b.zip, s.score AS snap_score, s.class AS snap_class, s.factors AS snap_factors,
      EXISTS (SELECT 1 FROM stage_history h WHERE h.lead_id = l.id AND h.to_stage IN ('meeting','proposal','negotiation','won')) OR l.stage IN ('meeting','proposal','negotiation','won') AS got_meeting
    FROM leads l JOIN businesses b ON b.id = l.business_id
    LEFT JOIN score_snapshots s ON s.id = (SELECT id FROM score_snapshots WHERE lead_id = l.id ORDER BY CASE event WHEN 'qualified' THEN 0 ELSE 1 END, id LIMIT 1)
    WHERE 1=1 ${demoClause(demo)}`);
}

/** Probability that a random won deal outscored a random lost deal (0.5 = coin flip). */
export function auc(pairs) {
  const pos = pairs.filter((p) => p.y === 1).map((p) => p.s), neg = pairs.filter((p) => p.y === 0).map((p) => p.s);
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return Math.round((wins / (pos.length * neg.length)) * 1000) / 1000;
}

export function calibration({ demo = '', bands = 'class' } = {}) {
  const s = getSettings();
  const T = s.scoring.thresholds;
  const rows = outcomeRows(demo).filter((r) => r.snap_score != null);
  const closed = rows.filter((r) => ['won', 'lost'].includes(r.stage));
  const missing = outcomeRows(demo).filter((r) => r.snap_score == null && ['won', 'lost'].includes(r.stage)).length;
  const defs = bands === 'decile'
    ? Array.from({ length: 10 }, (_, i) => ({ key: `d${i}`, label: `${i * 10}–${i === 9 ? 100 : i * 10 + 9}`, min: i * 10, max: i === 9 ? 100 : i * 10 + 9 }))
    : [{ key: 'low', label: `Low priority (0–${T.cold - 1})`, min: 0, max: T.cold - 1 }, { key: 'cold', label: `Cold (${T.cold}–${T.warm - 1})`, min: T.cold, max: T.warm - 1 },
      { key: 'warm', label: `Warm (${T.warm}–${T.hot - 1})`, min: T.warm, max: T.hot - 1 }, { key: 'hot', label: `Hot (${T.hot}–100)`, min: T.hot, max: 100 }];
  const minN = s.revenue.minBandSample;
  const out = defs.map((d) => {
    const xs = rows.filter((r) => r.snap_score >= d.min && r.snap_score <= d.max);
    const cl = xs.filter((r) => ['won', 'lost'].includes(r.stage));
    const won = cl.filter((r) => r.stage === 'won').length;
    return { ...d, leads: xs.length, meetings: xs.filter((r) => r.got_meeting).length, meetingRate: pct(xs.filter((r) => r.got_meeting).length, xs.length),
      closed: cl.length, won, winRate: pct(won, cl.length), revenue: cl.filter((r) => r.stage === 'won').reduce((a, r) => a + (r.value || 0), 0), enough: cl.length >= minN };
  });
  const a = auc(closed.map((r) => ({ s: r.snap_score, y: r.stage === 'won' ? 1 : 0 })));
  const inversions = [];
  const judged = out.filter((b) => b.enough);
  for (let i = 1; i < judged.length; i++) if (judged[i].winRate < judged[i - 1].winRate) inversions.push(`${judged[i].label} wins less often (${judged[i].winRate}%) than ${judged[i - 1].label} (${judged[i - 1].winRate}%)`);
  let status, message;
  if (closed.length < s.revenue.minClosedForCalibration) { status = 'insufficient'; message = `Needs at least ${s.revenue.minClosedForCalibration} closed deals with a recorded qualification score (have ${closed.length}).`; }
  else if (inversions.length) { status = 'inverted'; message = `Score bands are out of order: ${inversions.join('; ')}. Review the scoring weights or ICPs.`; }
  else if (a != null && a < 0.6) { status = 'weak'; message = `Scores barely separate wins from losses (accuracy ${a}). Higher scores should mean more wins — review weights, or train on your outcomes.`; }
  else if (a != null && a < 0.7) { status = 'fair'; message = `Scores separate wins from losses somewhat (accuracy ${a}; 0.5 is a coin flip, 0.7+ is good).`; }
  else { status = 'good'; message = a != null ? `Higher-scored leads win clearly more often (accuracy ${a}).` : 'Bands are in order.'; }
  return { status, message, auc: a, closed: closed.length, withSnapshot: rows.length, missingSnapshot: missing, bands: out, includesDemo: rows.some((r) => r.is_demo) };
}

// ---------- attribution ----------
export const DIMENSIONS = { source: 'Lead source', territory: 'Territory', industry: 'Industry', zip: 'ZIP code', icp: 'Ideal customer profile', campaign: 'Campaign', variant: 'Message variant', owner: 'Owner' };

export function attribution({ dimension = 'source', demo = '', from } = {}) {
  if (!DIMENSIONS[dimension]) throw new Error('Unknown dimension');
  const params = [];
  const f = from ? (params.push(from), 'AND l.created_at >= ?') : '';
  const rows = all(`SELECT l.id, l.stage, l.value, l.source, l.created_at, l.closed_at, l.is_demo, b.industry, b.zip,
      t.name AS territory, i.name AS icp, COALESCE(u.name, u.email) AS owner,
      (SELECT o.campaign_id FROM outreach o WHERE o.lead_id = l.id AND o.status = 'sent' AND o.step >= 1 ORDER BY o.sent_at LIMIT 1) AS campaign_id,
      (SELECT c.name || ' · ' || COALESCE(o.variant, '—') FROM outreach o LEFT JOIN campaigns c ON c.id = o.campaign_id WHERE o.lead_id = l.id AND o.status = 'sent' AND o.step >= 1 ORDER BY o.sent_at LIMIT 1) AS variant,
      (SELECT c.name FROM outreach o JOIN campaigns c ON c.id = o.campaign_id WHERE o.lead_id = l.id AND o.status = 'sent' AND o.step >= 1 ORDER BY o.sent_at LIMIT 1) AS campaign
    FROM leads l JOIN businesses b ON b.id = l.business_id LEFT JOIN territories t ON t.id = l.territory_id LEFT JOIN icps i ON i.id = l.icp_id LEFT JOIN users u ON u.id = l.owner_id
    WHERE 1=1 ${demoClause(demo)} ${f}`, ...params);
  const costs = all(`SELECT source, campaign_id, SUM(amount) amount FROM costs WHERE 1=1 ${demo === 'exclude' ? 'AND is_demo = 0' : demo === 'only' ? 'AND is_demo = 1' : ''} GROUP BY source, campaign_id`);
  const totalCost = costs.reduce((a, c) => a + c.amount, 0);
  const groups = new Map();
  for (const r of rows) {
    const key = (dimension === 'campaign' ? r.campaign : r[dimension]) || (['campaign', 'variant'].includes(dimension) ? 'No outreach sent' : 'Unknown');
    const g = groups.get(key) || { key, leads: 0, won: 0, lost: 0, open: 0, revenue: 0, cycles: [], campaignId: r.campaign_id };
    g.leads++;
    if (r.stage === 'won') { g.won++; g.revenue += r.value || 0; if (r.closed_at) g.cycles.push((new Date(r.closed_at) - new Date(r.created_at)) / DAY); }
    else if (r.stage === 'lost') g.lost++; else g.open++;
    groups.set(key, g);
  }
  const costFor = (g) => {
    if (dimension === 'source') { const c = costs.filter((x) => x.source === g.key).reduce((a, x) => a + x.amount, 0); return c || null; }
    if (dimension === 'campaign' && g.campaignId) { const c = costs.filter((x) => x.campaign_id === g.campaignId).reduce((a, x) => a + x.amount, 0); return c || null; }
    return null;
  };
  const list = [...groups.values()].map(({ cycles, campaignId, ...g }) => {
    const cost = costFor({ ...g, campaignId });
    return { ...g, winRate: pct(g.won, g.won + g.lost), revenuePerLead: g.leads ? Math.round(g.revenue / g.leads) : 0, avgDeal: g.won ? Math.round(g.revenue / g.won) : null,
      medianCycleDays: cycles.length ? Math.round(median(cycles)) : null, cost: cost == null ? null : Math.round(cost * 100) / 100, costPerWon: cost != null && g.won ? Math.round((cost / g.won) * 100) / 100 : null };
  }).sort((a, b) => b.revenue - a.revenue || b.leads - a.leads);
  const won = rows.filter((r) => r.stage === 'won');
  const revenue = won.reduce((a, r) => a + (r.value || 0), 0);
  const closedN = rows.filter((r) => ['won', 'lost'].includes(r.stage)).length;
  const cycles = won.filter((r) => r.closed_at).map((r) => (new Date(r.closed_at) - new Date(r.created_at)) / DAY);
  return {
    dimension, label: DIMENSIONS[dimension], rows: list,
    totals: { leads: rows.length, won: won.length, closed: closedN, winRate: pct(won.length, closedN), revenue, avgDeal: won.length ? Math.round(revenue / won.length) : null,
      revenuePerLead: rows.length ? Math.round(revenue / rows.length) : null, cost: costs.length ? Math.round(totalCost * 100) / 100 : null,
      costPerWon: costs.length && won.length ? Math.round((totalCost / won.length) * 100) / 100 : null, medianCycleDays: cycles.length ? Math.round(median(cycles)) : null },
    costNote: 'Costs are attributed where they are tagged: by source (e.g. Google Places calls) and by campaign. Other costs count only in totals.',
    includesDemo: rows.some((r) => r.is_demo)
  };
}

// ---------- lost reasons ----------
export function normalizeLostReason(code, note) {
  if (code && LOST_REASONS[code]) return { code, text: note ? `${LOST_REASONS[code]}: ${note}` : LOST_REASONS[code] };
  if (note) return { code: 'other', text: note };
  return null;
}

export function lostReasons({ demo = '' } = {}) {
  const rows = all(`SELECT l.lost_reason_code AS code, l.lost_reason, b.industry, i.name AS icp FROM leads l JOIN businesses b ON b.id = l.business_id LEFT JOIN icps i ON i.id = l.icp_id
    WHERE l.stage = 'lost' ${demoClause(demo)}`);
  const total = rows.length;
  const byReason = Object.entries(LOST_REASONS).map(([code, label]) => {
    const xs = rows.filter((r) => (r.code || 'other') === code);
    const byInd = {};
    for (const r of xs) byInd[r.industry] = (byInd[r.industry] || 0) + 1;
    return { code, label, count: xs.length, share: pct(xs.length, total), topIndustries: Object.entries(byInd).sort((a, b) => b[1] - a[1]).slice(0, 3) };
  }).filter((r) => r.count).sort((a, b) => b.count - a.count);
  const advice = { price: 'Many losses on price: qualify budget earlier, lead with a smaller first project, or tighten the ICP towards larger businesses.',
    timing: 'Many "not now" losses: move these to nurture with a dated follow-up instead of closing them out.',
    competitor: 'Losing to competitors: capture who won, and sharpen differentiation in outreach.',
    no_response: 'Many deals go silent: check speed to lead and follow-up cadence, and qualify intent earlier.',
    bad_fit: 'Many "not a fit" losses: tighten the ICP (industries, size, needs) so they are filtered out before outreach.',
    in_house: 'Prospects doing it in-house: target businesses without internal staff for this work.',
    no_decision: 'Deals stalling on no decision: confirm the decision-maker and a deadline in discovery meetings.' };
  const top = byReason[0];
  return { total, byReason, recommendation: top && top.share >= 30 && top.code !== 'other' && total >= 5 ? advice[top.code] : null, uncategorized: rows.filter((r) => !r.code).length };
}

// ---------- stage flow ----------
export function stageFlow({ demo = '', by = null, value = null } = {}) {
  const leads = all(`SELECT l.id, l.stage, l.owner_id, l.is_demo, b.industry, COALESCE(u.name, u.email) AS owner FROM leads l JOIN businesses b ON b.id = l.business_id LEFT JOIN users u ON u.id = l.owner_id WHERE 1=1 ${demoClause(demo)}`);
  const filtered = leads.filter((l) => !by || (by === 'owner' ? String(l.owner_id) === String(value) : l.industry === value));
  const hist = new Map();
  for (const h of all('SELECT lead_id, to_stage, at FROM stage_history ORDER BY at, id')) (hist.get(h.lead_id) || hist.set(h.lead_id, []).get(h.lead_id)).push(h);
  const nowMs = Date.now();
  const stages = FUNNEL.slice(0, -1).map((stage) => {
    let entered = 0, advanced = 0, current = 0;
    const dwell = [];
    for (const l of filtered) {
      const h = hist.get(l.id) || [];
      const i = h.findIndex((x) => x.to_stage === stage);
      if (i < 0) continue;
      entered++;
      const next = h[i + 1];
      if (h.slice(i + 1).some((x) => (FI[x.to_stage] ?? -1) > FI[stage])) advanced++;
      if (next) dwell.push((new Date(next.at) - new Date(h[i].at)) / DAY);
      else if (l.stage === stage) current++;
    }
    return { stage, entered, advanced, advanceRate: pct(advanced, entered), medianDays: dwell.length ? Math.round(median(dwell) * 10) / 10 : null, current };
  });
  // Bottleneck: lowest advance rate among stages with a meaningful number of entries (from qualified on).
  const cand = stages.filter((s) => FI[s.stage] >= FI.qualified && s.entered >= 5 && s.advanceRate != null);
  const bottleneck = cand.sort((a, b) => a.advanceRate - b.advanceRate)[0] || null;
  const summary = (key) => {
    const m = new Map();
    for (const l of leads) {
      const k = key === 'owner' ? l.owner_id ?? 0 : l.industry;
      const g = m.get(k) || { key: k, label: key === 'owner' ? l.owner || 'Unassigned' : l.industry, leads: 0, meetings: 0, won: 0, lost: 0 };
      g.leads++;
      const h = hist.get(l.id) || [];
      if (h.some((x) => ['meeting', 'proposal', 'negotiation', 'won'].includes(x.to_stage)) || ['meeting', 'proposal', 'negotiation', 'won'].includes(l.stage)) g.meetings++;
      if (l.stage === 'won') g.won++; if (l.stage === 'lost') g.lost++;
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ ...g, meetingRate: pct(g.meetings, g.leads), winRate: pct(g.won, g.won + g.lost) })).sort((a, b) => b.leads - a.leads);
  };
  return { stages, bottleneck, leads: filtered.length, byOwner: summary('owner'), byIndustry: summary('industry'), includesDemo: filtered.some((l) => l.is_demo) };
}

// ---------- learned scoring model ----------
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
/** L2-regularized logistic regression by gradient descent. X: rows of [0..1] features. */
export function trainLogistic(X, y, { iters = 1500, lr = 0.5, l2 = 0.01 } = {}) {
  const k = X[0].length;
  let w = new Array(k).fill(0), b = 0;
  for (let it = 0; it < iters; it++) {
    const gw = new Array(k).fill(0); let gb = 0;
    for (let i = 0; i < X.length; i++) {
      const err = sigmoid(X[i].reduce((s, x, j) => s + x * w[j], b)) - y[i];
      for (let j = 0; j < k; j++) gw[j] += err * X[i][j];
      gb += err;
    }
    for (let j = 0; j < k; j++) w[j] -= lr * (gw[j] / X.length + l2 * w[j]);
    b -= lr * (gb / X.length);
  }
  return { w, b, predict: (x) => sigmoid(x.reduce((s, v, j) => s + v * w[j], b)) };
}

export function modelStatus({ demo = 'exclude' } = {}) {
  const s = getSettings();
  const closed = outcomeRows(demo).filter((r) => ['won', 'lost'].includes(r.stage) && r.snap_factors);
  return { closedWithSnapshots: closed.length, required: s.revenue.minClosedForModel, ready: closed.length >= s.revenue.minClosedForModel, lastModel: s.revenue.lastModel };
}

/** Train on closed deals (live data by default), compare with current weights on a holdout set. */
export function trainModel({ demo = 'exclude', minClosed } = {}) {
  const s = getSettings();
  const keys = Object.keys(s.scoring.weights);
  const rows = outcomeRows(demo).filter((r) => ['won', 'lost'].includes(r.stage) && r.snap_factors);
  const need = minClosed ?? s.revenue.minClosedForModel;
  if (rows.length < need) throw new Error(`Needs ${need} closed deals with a recorded qualification score (have ${rows.length}).`);
  const data = rows.map((r) => { const f = J(r.snap_factors, {}); return { id: r.id, x: keys.map((k) => Number(f[k] ?? 0)), y: r.stage === 'won' ? 1 : 0, score: r.snap_score }; });
  if (!data.some((d) => d.y) || data.every((d) => d.y)) throw new Error('Needs both won and lost deals to learn from.');
  const hold = data.filter((d) => d.id % 4 === 0), trainSet = data.filter((d) => d.id % 4 !== 0);
  const m = trainLogistic(trainSet.map((d) => d.x), trainSet.map((d) => d.y));
  const currentAuc = auc(hold.map((d) => ({ s: d.score, y: d.y })));
  const learnedAuc = auc(hold.map((d) => ({ s: m.predict(d.x), y: d.y })));
  const pos = m.w.map((v) => Math.max(0, v));
  const sum = pos.reduce((a, b) => a + b, 0);
  let weights = null;
  if (sum > 0) {
    weights = Object.fromEntries(keys.map((k, i) => [k, Math.round((pos[i] / sum) * 100)]));
    const diff = 100 - Object.values(weights).reduce((a, b) => a + b, 0);
    const top = keys.reduce((a, k) => (weights[k] > weights[a] ? k : a), keys[0]);
    weights[top] += diff;
  }
  const better = weights && learnedAuc != null && currentAuc != null && learnedAuc > currentAuc;
  const result = { trainedAt: now(), trainedOn: trainSet.length, holdout: hold.length, currentAuc, learnedAuc, weights, currentWeights: s.scoring.weights,
    coefficients: Object.fromEntries(keys.map((k, i) => [k, Math.round(m.w[i] * 1000) / 1000])), recommend: Boolean(better),
    note: better ? 'Learned weights rank held-out deals better than the current weights.' : 'Learned weights do not beat the current weights on held-out deals — keep the current ones.', demo };
  saveSetting('revenue', { ...s.revenue, lastModel: result });
  return result;
}
