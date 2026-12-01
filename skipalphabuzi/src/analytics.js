// Dashboard metrics. Every number is computed from stored records; nothing is hard-coded.
// When demo records are included the response says so, and the UI shows a DEMO banner.
import { all, one, getSettings } from './db.js';
import { STAGES, forecast, stalledLeads } from './pipeline.js';
import { industryLabel } from './industries.js';
import { gridClusters } from './geo.js';
import { AGENTS } from './agents.js';
import { slaStats } from './sla.js';

const LABEL_TO_KEY = Object.fromEntries(STAGES.map((s) => [s.label, s.key]));
const IDX = Object.fromEntries(STAGES.map((s, i) => [s.key, i]));

/** Build WHERE fragments for lead/business filters. */
export function filterSql(q = {}, alias = { l: 'l', b: 'b' }) {
  const w = [], p = [];
  if (q.from) { w.push(`${alias.l}.created_at >= ?`); p.push(q.from); }
  if (q.to) { w.push(`${alias.l}.created_at < ?`); p.push(q.to); }
  if (q.industry) { w.push(`${alias.b}.industry = ?`); p.push(q.industry); }
  if (q.zip) { w.push(`${alias.b}.zip = ?`); p.push(q.zip); }
  if (q.territory) { w.push(`${alias.l}.territory_id = ?`); p.push(Number(q.territory)); }
  if (q.demo === 'exclude') w.push(`${alias.l}.is_demo = 0`);
  if (q.demo === 'only') w.push(`${alias.l}.is_demo = 1`);
  return { where: w.length ? `AND ${w.join(' AND ')}` : '', params: p };
}

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

export function dashboard(q = {}) {
  const f = filterSql(q);
  const base = `FROM leads l JOIN businesses b ON b.id = l.business_id WHERE 1=1 ${f.where}`;
  const leads = all(`SELECT l.id, l.stage, l.class, l.score, l.value, l.source, l.created_at, l.closed_at, l.is_demo, b.industry, b.zip ${base}`, ...f.params);
  const today = new Date().toISOString().slice(0, 10);
  const reached = reachedStages(leads.map((l) => l.id));
  const qualifiedIdx = IDX.qualified;
  // Furthest stage a lead has reached (lost/nurture leads keep credit for earlier progress).
  const far = (l) => Math.max(reached.get(l.id) ?? -1, ['lost', 'nurture'].includes(l.stage) ? -1 : IDX[l.stage]);
  const isQualified = (l) => far(l) >= qualifiedIdx;
  const won = leads.filter((l) => l.stage === 'won'), lost = leads.filter((l) => l.stage === 'lost');

  const out = all(`SELECT o.status, o.response, o.lead_id, o.sent_at FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id WHERE o.step >= 1 ${f.where}`, ...f.params);
  const sent = out.filter((o) => o.status === 'sent');
  const replied = sent.filter((o) => ['positive', 'neutral', 'negative', 'unsubscribe'].includes(o.response));
  const contactedLeads = new Set(sent.map((o) => o.lead_id));
  const meetings = all(`SELECT DISTINCT a.lead_id FROM activities a JOIN leads l ON l.id = a.lead_id JOIN businesses b ON b.id = l.business_id WHERE a.type = 'meeting_booked' ${f.where}`, ...f.params);
  const meetingsFromOutreach = meetings.filter((m) => contactedLeads.has(m.lead_id)).length;

  const costRows = all(`SELECT category, SUM(amount) total, MAX(is_demo) demo FROM costs WHERE 1=1 ${q.demo === 'exclude' ? 'AND is_demo = 0' : ''} ${q.from ? 'AND at >= ?' : ''} ${q.to ? 'AND at < ?' : ''} GROUP BY category`, ...[q.from, q.to].filter(Boolean));
  const totalCost = costRows.reduce((s, r) => s + r.total, 0);
  const qualifiedCount = leads.filter(isQualified).length;
  const revenue = won.reduce((s, l) => s + (l.value || 0), 0);
  const cycles = won.filter((l) => l.closed_at).map((l) => (new Date(l.closed_at) - new Date(l.created_at)) / 86400e3);
  const fc = forecast();

  const group = (key, labeler = (k) => k) => {
    const m = new Map();
    for (const l of leads) {
      const k = l[key] || 'unknown';
      const g = m.get(k) || { key: k, label: labeler(k), leads: 0, qualified: 0, hot: 0, warm: 0, won: 0, lost: 0, revenue: 0 };
      g.leads++; if (isQualified(l)) g.qualified++; if (l.class === 'hot') g.hot++; if (l.class === 'warm') g.warm++;
      if (l.stage === 'won') { g.won++; g.revenue += l.value || 0; } if (l.stage === 'lost') g.lost++;
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ ...g, winRate: pct(g.won, g.won + g.lost), qualifiedRate: pct(g.qualified, g.leads) })).sort((a, b) => b.leads - a.leads);
  };

  const funnel = STAGES.filter((s) => !['lost', 'nurture'].includes(s.key)).map((s, i) => ({
    key: s.key, label: s.label, count: leads.filter((l) => far(l) >= i).length
  }));

  return {
    filters: q,
    includesDemo: leads.some((l) => l.is_demo),
    demoShare: pct(leads.filter((l) => l.is_demo).length, leads.length),
    kpis: {
      totalLeads: leads.length,
      newToday: leads.filter((l) => l.created_at.slice(0, 10) === today).length,
      qualified: qualifiedCount,
      hot: leads.filter((l) => l.class === 'hot').length,
      warm: leads.filter((l) => l.class === 'warm').length,
      outreachSent: sent.length,
      responseRate: pct(replied.length, sent.length),
      bookingRate: pct(meetingsFromOutreach, contactedLeads.size),
      meetings: meetings.length,
      won: won.length, lost: lost.length,
      winRate: pct(won.length, won.length + lost.length),
      revenue,
      pipelineValue: fc.openValue, weightedPipeline: fc.weightedValue,
      avgSalesCycleDays: cycles.length ? Math.round(cycles.reduce((a, b) => a + b, 0) / cycles.length) : null,
      totalCost: costRows.length ? Math.round(totalCost * 100) / 100 : null,
      costPerQualifiedLead: costRows.length && qualifiedCount ? Math.round((totalCost / qualifiedCount) * 100) / 100 : null,
      cac: costRows.length && won.length ? Math.round((totalCost / won.length) * 100) / 100 : null
    },
    costs: costRows,
    funnel,
    byIndustry: group('industry', industryLabel),
    byZip: group('zip'),
    bySource: group('source'),
    byClass: ['hot', 'warm', 'cold', 'low'].map((c) => ({ key: c, count: leads.filter((l) => l.class === c).length })),
    trend: dailyTrend(leads),
    speedToLead: (({ medianMinutes, p90Minutes, metRate, judged, openNow, overdueNow, total }) => ({ medianMinutes, p90Minutes, metRate, judged, openNow, overdueNow, total }))(slaStats({ demo: q.demo, from: q.from })),
    agents: agentPerformance(),
    stalled: stalledLeads().slice(0, 8)
  };
}

function reachedStages(ids) {
  const m = new Map();
  if (!ids.length) return m;
  for (const a of all(`SELECT lead_id, detail FROM activities WHERE type = 'stage_change'`)) {
    const label = (a.detail.match(/→ (.+?) \((auto|manual)/) || [])[1];
    const k = LABEL_TO_KEY[label];
    if (k && !['lost', 'nurture'].includes(k)) m.set(a.lead_id, Math.max(m.get(a.lead_id) ?? 0, IDX[k]));
  }
  return m;
}

function dailyTrend(leads, days = 30) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400e3).toISOString().slice(0, 10);
    out.push({ date: d, discovered: leads.filter((l) => l.created_at.slice(0, 10) === d).length });
  }
  return out;
}

export function agentPerformance() {
  const rows = all(`SELECT agent, COUNT(*) runs, SUM(status='ok') ok, SUM(status='error') errors, SUM(items) items, AVG(ms) avg_ms, MAX(started_at) last_run FROM agent_runs GROUP BY agent`);
  const by = Object.fromEntries(rows.map((r) => [r.agent, r]));
  return Object.entries(AGENTS).map(([k, a]) => ({ key: k, label: a.label, does: a.does, runs: by[k]?.runs || 0, ok: by[k]?.ok || 0, errors: by[k]?.errors || 0, items: by[k]?.items || 0, avgMs: by[k] ? Math.round(by[k].avg_ms || 0) : null, lastRun: by[k]?.last_run || null }));
}

export function activityFeed(limit = 30) {
  return all(`SELECT a.*, b.name AS business, l.id AS lead_id FROM activities a JOIN leads l ON l.id = a.lead_id JOIN businesses b ON b.id = l.business_id ORDER BY a.at DESC, a.id DESC LIMIT ?`, limit);
}

/** Map data: points, ZIP stats, clusters, underserved markets, competitor concentration. */
export function geoIntel(q = {}) {
  const f = filterSql(q);
  const pts = all(`SELECT l.id, l.score, l.class, l.stage, l.is_demo, b.name, b.industry, b.zip, b.lat, b.lng, b.digital_maturity, b.subindustry
    FROM leads l JOIN businesses b ON b.id = l.business_id WHERE b.lat IS NOT NULL ${f.where}`, ...f.params);
  const comp = getSettings().company.competitorSubindustries || ['it_services', 'software'];
  const zips = new Map();
  for (const p of pts) {
    const z = zips.get(p.zip) || { zip: p.zip, businesses: 0, qualifiedPlus: 0, contacted: 0, won: 0, lost: 0, lowDigital: 0, competitors: 0, avgScore: 0, lat: 0, lng: 0 };
    z.businesses++; z.avgScore += p.score; z.lat += p.lat; z.lng += p.lng;
    if (IDX[p.stage] >= IDX.qualified && !['lost', 'nurture'].includes(p.stage)) z.qualifiedPlus++;
    if (IDX[p.stage] >= IDX.outreach && p.stage !== 'nurture') z.contacted++;
    if (p.stage === 'won') z.won++; if (p.stage === 'lost') z.lost++;
    if (['none', 'low'].includes(p.digital_maturity)) z.lowDigital++;
    if (comp.includes(p.subindustry)) z.competitors++;
    zips.set(p.zip, z);
  }
  const zipStats = [...zips.values()].filter((z) => z.zip).map((z) => ({
    ...z, avgScore: Math.round(z.avgScore / z.businesses), lat: z.lat / z.businesses, lng: z.lng / z.businesses,
    conversionRate: pct(z.won, z.won + z.lost), coverage: pct(z.contacted, z.businesses), lowDigitalShare: pct(z.lowDigital, z.businesses),
    opportunity: Math.round(z.businesses * (z.lowDigital / z.businesses) * (1 - z.contacted / z.businesses) * 10) / 10
  })).sort((a, b) => b.businesses - a.businesses);
  const underserved = zipStats.filter((z) => z.businesses >= 5).sort((a, b) => b.opportunity - a.opportunity).slice(0, 8)
    .map((z) => ({ zip: z.zip, businesses: z.businesses, lowDigitalShare: z.lowDigitalShare, coverage: z.coverage, competitors: z.competitors, opportunity: z.opportunity,
      why: `${z.lowDigitalShare}% of ${z.businesses} discovered businesses have weak digital presence; we've contacted ${z.coverage}%; ${z.competitors} competing providers listed.` }));
  const clusters = gridClusters(pts.filter((p) => !['won', 'lost'].includes(p.stage)).map((p) => ({ ...p, weight: p.score })), 1.5, 4).slice(0, 8).map(({ ids, ...c }) => ({ ...c, leadIds: ids.slice(0, 50) }));
  const territories = all(`SELECT t.id, t.name, t.type, t.radius_mi, t.center_lat, t.center_lng, t.zips, t.last_run_at,
      COUNT(l.id) leads, SUM(l.stage = 'won') won, SUM(l.stage = 'lost') lost, SUM(l.class IN ('hot','warm')) warmHot, SUM(CASE WHEN l.stage = 'won' THEN l.value ELSE 0 END) revenue
    FROM territories t LEFT JOIN leads l ON l.territory_id = t.id GROUP BY t.id`).map((t) => ({ ...t, conversionRate: pct(t.won, t.won + t.lost) }));
  return { points: pts, zipStats, underserved, clusters, territories, competitorBasis: `Counts of discovered businesses classified as ${comp.map((c) => c.replace('_', ' ')).join(' / ')} — only as complete as the providers' listings.`, includesDemo: pts.some((p) => p.is_demo), populationData: null };
}
