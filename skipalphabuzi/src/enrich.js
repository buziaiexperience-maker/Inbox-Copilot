// Enrichment: website audit (real HTTP check when allowed by robots.txt), conversion of
// technology facts into inferred-need signals, and the prospect profile. Every profile
// field carries a basis: 'verified' (from a source), 'estimate' (provider estimate) or
// 'inference' (our analysis / AI). The UI shows that label next to each value.
import { config } from './config.js';
import { all, getSettings, J, one, update, now } from './db.js';
import { industryLabel, subLabel, sizeBand } from './industries.js';
import { recordSignal } from './signals.js';
import { structured, withFallback } from './ai.js';

const UA = 'SkipAlphaBuzi-SiteCheck/0.1 (+business website quality check)';

async function robotsAllows(origin, fetchImpl) {
  try {
    const r = await fetchImpl(`${origin}/robots.txt`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) return true;
    const txt = await r.text();
    let applies = false, disallowRoot = false;
    for (const line of txt.split(/\r?\n/)) {
      const [k, ...v] = line.split(':'); const val = v.join(':').trim();
      if (/^user-agent$/i.test(k.trim())) applies = val === '*' || /skipalphabuzi/i.test(val);
      else if (applies && /^disallow$/i.test(k.trim()) && val === '/') disallowRoot = true;
    }
    return !disallowRoot;
  } catch { return true; }
}

/** Fetch a homepage once and extract observable quality facts. */
export async function auditWebsite(url, fetchImpl = fetch) {
  const u = new URL(/^https?:/i.test(url) ? url : `http://${url}`);
  if (!(await robotsAllows(u.origin, fetchImpl))) return { checked: false, reason: 'robots.txt disallows automated access' };
  const t0 = Date.now();
  let res, html = '', httpsWorks = false;
  try {
    res = await fetchImpl(`https://${u.host}/`, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(10000) });
    httpsWorks = res.ok;
  } catch { /* fall through to http */ }
  if (!res?.ok) {
    try { res = await fetchImpl(`http://${u.host}/`, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(10000) }); }
    catch (e) { return { checked: true, reachable: false, error: e.message }; }
  }
  html = (await res.text()).slice(0, 1_500_000);
  return { checked: true, reachable: res.ok, ...analyzeHtml(html, { https: httpsWorks || /^https:/.test(res.url || ''), responseMs: Date.now() - t0, bytes: html.length }) };
}

export function analyzeHtml(html, { https, responseMs, bytes }) {
  const h = html.toLowerCase();
  const years = [...h.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/g)].map((m) => Number(m[1])).filter((y) => y > 1995 && y <= new Date().getFullYear() + 1);
  const gen = (h.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/) || [])[1] || null;
  const jq = (h.match(/jquery[.-]?(\d+\.\d+)(?:\.\d+)?(?:\.min)?\.js/) || [])[1];
  return {
    https, responseMs, bytes,
    mobileViewport: /<meta[^>]+name=["']viewport["']/.test(h),
    copyrightYear: years.length ? Math.max(...years) : null,
    cms: gen, jqueryVersion: jq || null,
    title: (html.match(/<title[^>]*>([^<]{0,200})/i) || [])[1]?.trim() || null,
    metaDescription: /<meta[^>]+name=["']description["']/.test(h),
    onlineBooking: /(book (now|online|an appointment)|schedule (now|online|an appointment)|calendly|acuityscheduling|square\.site\/book|vagaro|mindbody|zocdoc|opentable|resy)/.test(h),
    contactForm: /<form[\s\S]{0,4000}?(email|message|phone)/.test(h),
    chatWidget: /(intercom|drift|tawk\.to|livechat|hubspot.*conversations|crisp\.chat)/.test(h)
  };
}

/** Turn technology facts into inferred-need signals (shared by live audits and demo data). */
export function needsFromTech(tech, website) {
  const out = [];
  const yr = new Date().getFullYear();
  if (!website) return [{ type: 'website_missing', detail: 'No website listed with any source we checked.', confidence: 0.6 }];
  if (!tech) return out;
  if (tech.reachable === false) out.push({ type: 'website_outdated', title: 'Website unreachable', detail: `Listed website did not load${tech.error ? ` (${tech.error})` : ''}.`, confidence: 0.55 });
  if (tech.https === false) out.push({ type: 'website_no_https', detail: 'Site does not serve a working HTTPS page (browsers show "Not secure").' });
  if (tech.mobileViewport === false) out.push({ type: 'website_not_mobile', detail: 'No responsive viewport tag — likely hard to use on phones.' });
  if (tech.copyrightYear && yr - tech.copyrightYear >= 3) out.push({ type: 'website_outdated', detail: `Footer copyright year is ${tech.copyrightYear}.`, confidence: Math.min(0.8, 0.45 + (yr - tech.copyrightYear) * 0.05) });
  const wp = String(tech.cms || '').match(/wordpress\s*(\d+)\.(\d+)/i);
  if (wp && Number(wp[1]) < 6) out.push({ type: 'outdated_tech', detail: `Runs ${tech.cms} (current major is 6.x).` });
  if (tech.jqueryVersion && Number(tech.jqueryVersion.split('.')[0]) < 3) out.push({ type: 'outdated_tech', title: 'Outdated JavaScript libraries', detail: `Loads jQuery ${tech.jqueryVersion}.`, confidence: 0.5 });
  if (tech.responseMs > 3500) out.push({ type: 'website_slow', detail: `Homepage took ${(tech.responseMs / 1000).toFixed(1)}s to respond.` });
  if (tech.onlineBooking === false && tech.contactForm === false) out.push({ type: 'no_online_booking', detail: 'No online booking or contact form found on the homepage.' });
  else if (tech.onlineBooking === false) out.push({ type: 'no_online_booking', title: 'No online booking', detail: 'Homepage has no online booking/scheduling.', confidence: 0.45 });
  return out;
}

export function digitalMaturity(website, tech) {
  if (!website) return 'none';
  if (!tech || tech.checked === false) return 'unknown';
  let pts = 0;
  if (tech.https) pts++; if (tech.mobileViewport) pts++; if (tech.onlineBooking || tech.chatWidget) pts++;
  if (tech.copyrightYear && new Date().getFullYear() - tech.copyrightYear < 2) pts++;
  if (tech.metaDescription) pts++;
  return pts >= 4 ? 'high' : pts >= 2 ? 'medium' : 'low';
}

const PROFILE_TOOL = {
  name: 'record_profile',
  description: 'Record AI inferences for a business prospect profile.',
  input_schema: {
    type: 'object',
    properties: {
      painPoints: { type: 'array', items: { type: 'string' }, description: 'Likely pain points, each tied to evidence provided. Max 4.' },
      recommendedServices: { type: 'array', items: { type: 'string' }, description: 'Which of the seller\'s offers fit, max 3.' },
      outreachStrategy: { type: 'string', description: 'Two sentences: angle, channel, and timing for first contact.' }
    },
    required: ['painPoints', 'recommendedServices', 'outreachStrategy']
  }
};

function rulesInference(b, signals, offer) {
  const pains = [], recs = new Set();
  const has = (t) => signals.some((s) => s.type === t);
  if (has('website_missing')) { pains.push('No website, so new customers searching online cannot find or vet them'); recs.add('Website build with local SEO'); }
  if (has('website_not_mobile') || has('website_outdated') || has('website_no_https')) { pains.push('Website looks dated or untrusted on phones, which costs inquiries'); recs.add('Website modernization'); }
  if (has('no_online_booking')) { pains.push('Customers cannot book or request quotes online, so staff time goes to phone tag'); recs.add('Online booking + AI intake automation'); }
  if (has('hiring')) { pains.push('Hiring for admin/office roles suggests manual workload is growing'); recs.add('AI automation for scheduling and follow-ups'); }
  if (has('expansion') || has('new_location')) { pains.push('Expansion stretches processes built for one location'); recs.add('Multi-location operations automation'); }
  if (has('new_registration')) { pains.push('New business still setting up its customer-acquisition stack'); recs.add('Launch package: website, booking and CRM'); }
  if (has('operational_challenge')) pains.push('Publicly described operational bottleneck (see signal)');
  if (!recs.size) recs.add(offer || 'Discovery call to assess fit');
  const lead = signals.find((s) => ['verified_intent', 'engagement', 'trigger_event'].includes(s.category)) || signals[0];
  return {
    painPoints: pains.slice(0, 4), recommendedServices: [...recs].slice(0, 3),
    outreachStrategy: lead
      ? `Open with the observed ${lead.title.toLowerCase()} and one concrete improvement for a ${subLabel(b.industry, b.subindustry).toLowerCase()}. Email the ${b.public_email ? 'business inbox' : 'best available contact'} on a Tuesday–Thursday morning; offer a 15-minute call, no attachment.`
      : `No strong signal yet — keep in nurture, and lead with a short, relevant resource for ${industryLabel(b.industry).toLowerCase()} businesses if contacted.`
  };
}

/** Build/refresh the profile and needs for a business. Live website audit only for non-demo records. */
export async function enrichBusiness(businessId, { fetchImpl = fetch, audit } = {}) {
  audit ??= config.websiteAudit;
  const b = one('SELECT * FROM businesses WHERE id = ?', businessId);
  if (!b) return null;
  let tech = J(b.tech, {});
  if (!b.is_demo && b.website && audit) {
    const prevStreak = tech.unreachableStreak || 0;
    try { tech = await auditWebsite(b.website, fetchImpl); } catch (e) { tech = { checked: false, reason: e.message }; }
    // Two failed checks in a row flags "may have closed" in Data quality (never auto-closes).
    tech.unreachableStreak = tech.reachable === false ? prevStreak + 1 : tech.reachable ? 0 : prevStreak;
  }
  const src = b.is_demo ? 'Demo data generator' : b.website ? `Website check of ${b.domain || b.website}` : 'Provider listings';
  for (const n of needsFromTech(tech && Object.keys(tech).length ? tech : null, b.website)) {
    recordSignal(businessId, { ...n, source: src, sourceUrl: b.is_demo ? null : b.website, verification: 'inferred', isDemo: b.is_demo });
  }
  const signals = all('SELECT * FROM signals WHERE business_id = ?', businessId);
  const settings = getSettings();
  const facts = { name: b.name, industry: industryLabel(b.industry), sub: subLabel(b.industry, b.subindustry), city: b.city, employees: b.employees_est, website: b.website, tech, signals: signals.map((s) => `${s.title}: ${s.detail} [${s.category}]`) };
  const { value: inf, generator } = await withFallback(
    () => structured({
      system: `You profile small-business prospects for ${settings.company.name}, which sells: ${settings.company.offer}. Use ONLY the facts given. Never invent facts, numbers, people or events. Each pain point must reference a listed signal. If evidence is thin, say so.`,
      prompt: `<facts>${JSON.stringify(facts)}</facts>\nCall record_profile.`, tool: PROFILE_TOOL, maxTokens: 800
    }),
    () => rulesInference(b, signals, settings.company.offer)
  );
  const yr = new Date().getFullYear();
  const asOf = now();
  const v = (value, basis, source) => ({ value, basis, source, asOf });
  const baseSrc = b.is_demo ? 'Demo data generator' : b.source_primary;
  const profile = {
    description: v(b.description || `${subLabel(b.industry, b.subindustry)} in ${b.city || b.zip || 'the area'}`, b.description ? 'verified' : 'inference', b.description ? baseSrc : 'classification'),
    industry: v(`${industryLabel(b.industry)} › ${subLabel(b.industry, b.subindustry)}`, J(b.profile, {}).classification?.confidence >= 0.8 ? 'verified' : 'inference', J(b.profile, {}).classification?.basis || 'classification'),
    employees: b.employees_est != null ? v(`~${b.employees_est} (${sizeBand(b.employees_est)})`, 'estimate', baseSrc) : v(null, 'unknown', 'No reliable source'),
    revenue: b.revenue_est != null ? v(`~$${Math.round(b.revenue_est / 1000)}k / yr`, 'estimate', baseSrc) : v(null, 'unknown', 'No reliable source'),
    yearsInBusiness: b.founded_year ? v(yr - b.founded_year, b.is_demo ? 'estimate' : 'verified', baseSrc) : v(null, 'unknown', 'No reliable source'),
    digitalPresence: v(digitalMaturity(b.website, tech), tech?.checked ? 'verified' : 'inference', tech?.checked ? 'Website check' : src),
    painPoints: v(inf.painPoints || [], 'inference', generator),
    recommendedServices: v(inf.recommendedServices || [], 'inference', generator),
    outreachStrategy: v(inf.outreachStrategy || '', 'inference', generator),
    classification: J(b.profile, {}).classification
  };
  update('businesses', businessId, { tech, profile, digital_maturity: digitalMaturity(b.website, tech), last_enriched_at: asOf, updated_at: asOf });
  return { profile, generator, signals: signals.length };
}
