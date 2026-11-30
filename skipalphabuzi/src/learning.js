// Feedback loop: learns conversion rates from closed deals and outreach outcomes, and
// feeds them back into scoring (historical factor), targeting and messaging (A/B results).
import { all, getSettings } from './db.js';
import { industryLabel } from './industries.js';

let cache = null, cacheAt = 0;
/** Laplace-smoothed win rates by industry, ZIP and source from closed won/lost leads. */
export function historicalRates({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < 60e3) return cache;
  const rows = all(`SELECT l.stage, l.source, b.industry, b.zip FROM leads l JOIN businesses b ON b.id = l.business_id WHERE l.stage IN ('won','lost')`);
  const won = rows.filter((r) => r.stage === 'won').length;
  const baseline = (won + 1) / (rows.length + 2);
  const group = (key) => {
    const m = {};
    for (const r of rows) {
      const k = r[key] || 'unknown';
      m[k] ||= { won: 0, n: 0 };
      m[k].n++; if (r.stage === 'won') m[k].won++;
    }
    for (const v of Object.values(m)) v.rate = (v.won + baseline * 2) / (v.n + 2); // shrink toward baseline
    return m;
  };
  cache = { baseline, closed: rows.length, industry: group('industry'), zip: group('zip'), source: group('source') };
  cacheAt = Date.now();
  return cache;
}
export const invalidateLearning = () => { cache = null; };

/** Two-proportion z-test; returns p-value (two-sided). */
export function zTest(s1, n1, s2, n2) {
  if (!n1 || !n2) return 1;
  const p = (s1 + s2) / (n1 + n2), se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return 1;
  const z = Math.abs(s1 / n1 - s2 / n2) / se;
  // erfc approximation (Abramowitz–Stegun 7.1.26)
  const t = 1 / (1 + 0.3275911 * (z / Math.SQRT2));
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-(z * z) / 2);
  return Math.min(1, erfc);
}

/** A/B results per campaign: reply and meeting rates per variant, with significance. */
export function abResults() {
  const minN = getSettings().learning.minSampleForAB;
  const rows = all(`SELECT o.campaign_id, c.name AS campaign, o.variant,
      COUNT(*) AS sent,
      SUM(CASE WHEN o.response IN ('positive','neutral') THEN 1 ELSE 0 END) AS replies,
      SUM(CASE WHEN o.response = 'positive' THEN 1 ELSE 0 END) AS positive,
      SUM(CASE WHEN EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = o.lead_id AND a.type = 'meeting_booked' AND a.at >= o.sent_at) THEN 1 ELSE 0 END) AS meetings
    FROM outreach o LEFT JOIN campaigns c ON c.id = o.campaign_id
    WHERE o.status = 'sent' AND o.variant IS NOT NULL GROUP BY o.campaign_id, o.variant ORDER BY o.campaign_id, o.variant`);
  const byCampaign = {};
  for (const r of rows) (byCampaign[r.campaign_id] ||= { campaignId: r.campaign_id, campaign: r.campaign || 'Ad-hoc', variants: [] }).variants.push({ ...r, replyRate: r.sent ? r.replies / r.sent : 0, meetingRate: r.sent ? r.meetings / r.sent : 0 });
  for (const c of Object.values(byCampaign)) {
    const [a, b] = c.variants;
    if (a && b) {
      c.pValue = zTest(a.meetings + a.positive, a.sent, b.meetings + b.positive, b.sent);
      const enough = a.sent >= minN && b.sent >= minN;
      const leader = (a.meetings + a.positive) / a.sent >= (b.meetings + b.positive) / b.sent ? a : b;
      c.verdict = !enough ? `Need ≥${minN} sends per variant before calling a winner` : c.pValue < 0.05 ? `Variant ${leader.variant} wins on qualified responses (p=${c.pValue.toFixed(3)})` : `No significant difference yet (p=${c.pValue.toFixed(2)})`;
      c.winner = enough && c.pValue < 0.05 ? leader.variant : null;
    }
  }
  return Object.values(byCampaign);
}

/** Plain-language insights the UI and assistant surface. Each cites its sample size. */
export function insights() {
  const h = historicalRates({ fresh: true });
  const out = [];
  if (h.closed < 5) {
    out.push({ kind: 'info', text: `Only ${h.closed} closed deals so far — scoring uses neutral historical weights until there are at least 5.` });
    return out;
  }
  const inds = Object.entries(h.industry).filter(([, v]) => v.n >= 3).sort((a, b) => b[1].rate - a[1].rate);
  if (inds.length) out.push({ kind: 'prioritize', text: `Highest win rate: ${industryLabel(inds[0][0])} at ${Math.round(inds[0][1].rate * 100)}% (n=${inds[0][1].n}). Consider raising its discovery target.` });
  if (inds.length > 1) { const w = inds[inds.length - 1]; out.push({ kind: 'deprioritize', text: `Lowest win rate: ${industryLabel(w[0])} at ${Math.round(w[1].rate * 100)}% (n=${w[1].n}).` }); }
  const zips = Object.entries(h.zip).filter(([, v]) => v.n >= 3).sort((a, b) => b[1].rate - a[1].rate);
  if (zips.length) out.push({ kind: 'geo', text: `Best-converting ZIP: ${zips[0][0]} (${Math.round(zips[0][1].rate * 100)}%, n=${zips[0][1].n}).` });
  const srcs = Object.entries(h.source).filter(([, v]) => v.n >= 3).sort((a, b) => b[1].rate - a[1].rate);
  if (srcs.length) out.push({ kind: 'source', text: `Best lead source: ${srcs[0][0]} (${Math.round(srcs[0][1].rate * 100)}% win rate, n=${srcs[0][1].n}).` });
  for (const c of abResults()) if (c.winner) out.push({ kind: 'messaging', text: `${c.campaign}: ${c.verdict}. Make it the default.` });
  return out;
}
