// Discovery engine: territory → provider searches → normalize → dedupe/merge → contacts,
// signals → lead (distance, territory) → verify → enrich → score → auto-progress.
import { all, getSettings, insert, J, one, run, update, now } from './db.js';
import { bbox, haversineMi, pointInPolygon, resolveZip, nearestKnownZip, ZIP_CENTROIDS } from './geo.js';
import { classify } from './industries.js';
import { recordSignal } from './signals.js';
import { encrypt, emailHash, isEmail, isRoleAccount } from './security.js';
import { enrichBusiness } from './enrich.js';
import { rescoreLead } from './scoring.js';
import { applyEvent } from './pipeline.js';
import * as demo from './providers/demo.js';
import * as osm from './providers/osm.js';
import * as gplaces from './providers/googlePlaces.js';
import { config } from './config.js';
import { verifyStaleContacts } from './deliverability.js';
import { markClosed } from './dataquality.js';
import { recordStageChange } from './revenue.js';

export const PROVIDERS = { demo, osm, google_places: gplaces };
export function providerStatus() {
  const enabled = getSettings().automation.providers;
  return Object.values(PROVIDERS).map((p) => ({ name: p.name, label: p.label, configured: p.name === 'demo' ? config.demo : p.available(), enabled: enabled.includes(p.name) }));
}
function activeProviders(requested) {
  const enabled = getSettings().automation.providers;
  return Object.values(PROVIDERS).filter((p) => (requested ? requested.includes(p.name) : enabled.includes(p.name)) && (p.name === 'demo' ? config.demo : p.available()));
}

export const normName = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/\b(inc|llc|pllc|pa|co|corp|company|ltd|the)\b\.?/g, '').replace(/[^a-z0-9]/g, '');
export const domainOf = (url) => { try { return url ? new URL(/^https?:/i.test(url) ? url : `http://${url}`).hostname.replace(/^www\./, '').toLowerCase() : null; } catch { return null; } };
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10) || null;

/** Find an existing business that is the same entity as this raw record. */
// Hosts where many unrelated businesses share one domain (a profile path, not a site of their
// own), plus free/ISP mailbox domains. Their domain says nothing about which business it is.
const SHARED_HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'linktr.ee', 'linkedin.com', 'twitter.com', 'x.com', 'tiktok.com',
  'youtube.com', 'youtu.be', 'yelp.com', 'nextdoor.com', 'google.com', 'goo.gl', 'g.page', 'sites.google.com', 'business.site', 'mapquest.com',
  'angi.com', 'homeadvisor.com', 'thumbtack.com', 'houzz.com', 'bbb.org', 'yellowpages.com', 'booksy.com', 'vagaro.com', 'styleseat.com',
  'squareup.com', 'square.site', 'calendly.com', 'etsy.com', 'amazon.com',
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com',
  'aol.com', 'protonmail.com', 'proton.me', 'gmx.com', 'mail.com', 'zoho.com', 'comcast.net', 'att.net', 'sbcglobal.net', 'bellsouth.net',
  'verizon.net', 'charter.net', 'cox.net', 'earthlink.net', 'spectrum.net', 'frontier.com', 'windstream.net'];
/** True when a domain is shared by unrelated businesses (social profiles, directories, mailbox providers). */
export const isSharedDomain = (d) => Boolean(d) && SHARED_HOSTS.some((h) => d === h || d.endsWith(`.${h}`));
/** The domain to use as an identity key, or null when it can't identify a single business. */
export const identityDomain = (url) => { const d = domainOf(url); return d && !isSharedDomain(d) ? d : null; };

export function findDuplicate(rec) {
  if (rec.externalId) {
    const r = one(`SELECT b.id FROM businesses b, json_each(b.external_ids) j WHERE j.value = ?`, rec.externalId);
    if (r) return { id: r.id, by: 'external id' };
  }
  // A shared website domain alone is not proof: franchise branches share one. Merge on the domain only
  // when the records are at the same place (within 0.25 mi) or, without coordinates, have the same name.
  const nn = normName(rec.name);
  const dom = identityDomain(rec.website);
  if (dom) {
    for (const c of all('SELECT id, norm_name, lat, lng FROM businesses WHERE domain = ?', dom)) {
      const near = rec.lat != null && c.lat != null ? haversineMi(rec, c) <= 0.25 : c.norm_name === nn;
      if (near) return { id: c.id, by: 'website domain' };
    }
  }
  if (rec.zip) { const r = one('SELECT id FROM businesses WHERE norm_name = ? AND zip = ?', nn, rec.zip); if (r) return { id: r.id, by: 'name + ZIP' }; }
  const ph = digits(rec.phone);
  if (ph && !/55501\d\d$/.test(ph)) { // 555-01xx is the reserved fictional range (demo data)
    const r = one(`SELECT id FROM businesses WHERE replace(replace(replace(replace(replace(phone,'(',''),')',''),'-',''),' ',''),'+1','') LIKE ?`, `%${ph}`); if (r) return { id: r.id, by: 'phone' };
  }
  if (rec.lat != null) {
    const bb = bbox(rec, 0.1);
    for (const c of all('SELECT id, norm_name, lat, lng FROM businesses WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?', bb.minLat, bb.maxLat, bb.minLng, bb.maxLng))
      if (c.norm_name === nn || (nn.length > 5 && (c.norm_name.includes(nn) || nn.includes(c.norm_name)))) return { id: c.id, by: 'name + location' };
  }
  return null;
}

/** Resolve a territory row to a search area + membership test. */
export async function territoryArea(t) {
  const zips = J(t.zips, t.zips) || [];
  if (t.type === 'radius' || t.type === 'city' || t.type === 'county' || t.type === 'state') {
    let center = t.center_lat != null ? { lat: t.center_lat, lng: t.center_lng } : null;
    if (!center && zips[0]) center = await resolveZip(zips[0]);
    if (!center) throw new Error(`Territory "${t.name}" needs a center point or ZIP`);
    const field = { city: 'city', county: 'county', state: 'state' }[t.type];
    const want = String(t[field] || '').toLowerCase();
    return { searches: [{ center, radiusMi: t.radius_mi || 25 }], center, label: t.name,
      contains: (b) => haversineMi(center, b) <= (t.radius_mi || 25) && (!field || !want || String(b[field] || '').toLowerCase() === want) };
  }
  if (t.type === 'zip_list') {
    const centers = (await Promise.all(zips.map((z) => resolveZip(z)))).filter(Boolean);
    if (!centers.length) throw new Error(`Could not resolve any ZIPs in "${t.name}"`);
    const center = { lat: centers.reduce((s, c) => s + c.lat, 0) / centers.length, lng: centers.reduce((s, c) => s + c.lng, 0) / centers.length };
    return { searches: centers.map((c) => ({ center: c, radiusMi: 4 })), center, label: t.name,
      contains: (b) => zips.includes(b.zip) || (!b.zip && centers.some((c) => haversineMi(c, b) <= 2)) };
  }
  if (t.type === 'polygon') {
    const poly = J(t.polygon, t.polygon);
    if (!Array.isArray(poly) || poly.length < 3) throw new Error('Polygon territories need at least 3 points');
    const center = { lat: poly.reduce((s, p) => s + p[1], 0) / poly.length, lng: poly.reduce((s, p) => s + p[0], 0) / poly.length };
    const radiusMi = Math.max(...poly.map(([lng, lat]) => haversineMi(center, { lat, lng }))) + 0.5;
    return { searches: [{ center, radiusMi }], center, label: t.name, contains: (b) => pointInPolygon(b, poly) };
  }
  throw new Error(`Unknown territory type ${t.type}`);
}

/** Insert or merge one raw provider record. Returns { businessId, leadId, created, duplicateBy }. */
export function ingestRecord(rec, { territory = null, center = null, refLabel = null, leadSource = null } = {}) {
  if (!rec.name || (rec.lat == null && rec.source !== 'inbound')) return null;
  const cls = classify({ name: rec.name, description: rec.description, naics: rec.naics, osmTags: rec.osmTags, googleTypes: rec.googleTypes });
  const zip = rec.zip || (rec.lat != null ? nearestKnownZip(rec)?.zip : null) || null;
  const dup = findDuplicate({ ...rec, zip });
  let businessId, created = false;
  if (dup) {
    businessId = dup.id;
    const b = one('SELECT * FROM businesses WHERE id = ?', businessId);
    const sources = [...new Set([...(J(b.sources, []) || []), rec.source])];
    const ext = { ...(J(b.external_ids, {}) || {}), [rec.source]: rec.externalId };
    // Fill gaps only; never overwrite an existing value with another source's guess.
    update('businesses', businessId, {
      sources, external_ids: ext, phone: b.phone || rec.phone, website: b.website || rec.website, domain: b.domain || domainOf(rec.website),
      public_email: b.public_email || (isEmail(rec.email) ? rec.email : null), address: b.address || rec.address, zip: b.zip || zip,
      city: b.city || rec.city, county: b.county || rec.county, state: b.state || rec.state, founded_year: b.founded_year || rec.foundedYear,
      verification: sources.filter((s) => s !== 'demo').length >= 2 ? 'verified' : b.verification, updated_at: now()
    });
  } else {
    created = true;
    businessId = insert('businesses', {
      name: rec.name, norm_name: normName(rec.name), description: rec.description || null,
      industry: cls.industry, subindustry: cls.subindustry, naics: cls.naics || rec.naics || null,
      address: rec.address, city: rec.city, county: rec.county || (zip && ZIP_CENTROIDS[zip]?.county) || null, state: rec.state, zip, lat: rec.lat, lng: rec.lng,
      phone: rec.phone, website: rec.website, domain: domainOf(rec.website), public_email: isEmail(rec.email) ? rec.email : null,
      employees_est: rec.employees ?? null, revenue_est: rec.revenue ?? null, founded_year: rec.foundedYear ?? null, locations: rec.locations ?? null,
      tech: rec.tech || {}, profile: { classification: cls }, sources: [rec.source], source_primary: rec.source,
      external_ids: rec.externalId ? { [rec.source]: rec.externalId } : {}, is_demo: rec.isDemo ? 1 : 0,
      cache_expires_at: rec.cacheDays ? new Date(Date.now() + rec.cacheDays * 86400e3).toISOString() : null
    });
  }
  for (const c of rec.contacts || []) addContact(businessId, { ...c, isDemo: rec.isDemo });
  // A business email published in the listing becomes a (role) contact so it is verified up front.
  if (isEmail(rec.email)) addContact(businessId, { email: rec.email, source: `${rec.source} public listing`, isDemo: rec.isDemo });
  for (const s of rec.signals || []) recordSignal(businessId, { ...s, source: s.source || (rec.isDemo ? 'Demo data generator' : rec.source), sourceUrl: s.sourceUrl || rec.sourceUrl, isDemo: rec.isDemo });

  let lead = one('SELECT * FROM leads WHERE business_id = ?', businessId);
  const biz = one('SELECT lat, lng, is_demo FROM businesses WHERE id = ?', businessId);
  const dist = center && biz.lat != null ? Math.round(haversineMi(center, biz) * 10) / 10 : null;
  if (!lead) {
    const leadId = insert('leads', { business_id: businessId, territory_id: territory?.id ?? null, distance_mi: dist, ref_label: refLabel, is_demo: biz.is_demo, source: leadSource || rec.source, last_activity_at: now() });
    recordStageChange(leadId, null, 'new', { actor: 'agent:discovery', isDemo: biz.is_demo });
    insert('activities', { lead_id: leadId, type: 'discovered', detail: `Discovered via ${rec.source}${territory ? ` in territory "${territory.name}"` : ''}`, actor: 'agent:discovery', is_demo: biz.is_demo });
    lead = { id: leadId };
  } else if (dist != null && (lead.distance_mi == null || dist < lead.distance_mi)) {
    update('leads', lead.id, { distance_mi: dist, ref_label: refLabel, territory_id: lead.territory_id ?? territory?.id ?? null });
  }
  return { businessId, leadId: lead.id, created, duplicateBy: dup?.by || null };
}

export function addContact(businessId, c) {
  if (!isEmail(c.email) && !c.phone) return null;
  const h = isEmail(c.email) ? emailHash(c.email) : null;
  if (h && one('SELECT id FROM contacts WHERE business_id = ? AND email_hash = ?', businessId, h)) return null;
  return insert('contacts', {
    business_id: businessId, name: c.name || null, title: c.title || null, email_enc: encrypt(c.email), email_hash: h,
    phone_enc: encrypt(c.phone), source: c.source || 'unknown', basis: c.basis || (c.isDemo ? 'demo' : 'verified'),
    is_role_account: h && isRoleAccount(c.email) ? 1 : 0, is_demo: c.isDemo ? 1 : 0
  });
}

/** Verify → enrich → score → auto-progress one lead. */
export async function processLead(leadId, opts = {}) {
  const lead = one('SELECT * FROM leads WHERE id = ?', leadId);
  const b = one('SELECT * FROM businesses WHERE id = ?', lead.business_id);
  const settings = getSettings();
  await enrichBusiness(b.id, opts);
  await verifyStaleContacts({ businessId: b.id, limit: 10 });
  const fresh = one('SELECT * FROM businesses WHERE id = ?', b.id);
  const tech = J(fresh.tech, {});
  const verified = fresh.verification === 'verified' || (fresh.is_demo && fresh.phone && fresh.address) || tech.reachable === true || fresh.source_primary === 'google_places';
  if (verified) {
    if (fresh.verification !== 'verified') update('businesses', b.id, { verification: 'verified' });
    applyEvent(leadId, 'data_verified', { actor: 'agent:verification', detail: fresh.is_demo ? 'demo record' : tech.reachable ? 'website reachable' : 'multi-source match' });
    applyEvent(leadId, 'enriched', { actor: 'agent:enrichment' });
  }
  const r = rescoreLead(leadId, settings);
  if (verified && r.score >= settings.scoring.qualifiedMin && !lead.suppressed) applyEvent(leadId, 'qualified', { actor: 'agent:qualification', detail: `score ${r.score}` });
  return r;
}

/**
 * Run discovery for one territory (or an ad-hoc area). Stops when `target` leads at or above
 * the minimum quality score have been added, so volume never beats relevance.
 */
export async function discover({ territory = null, area = null, industries = [], providers = null, target, fetchImpl } = {}) {
  const settings = getSettings();
  target ??= territory?.daily_target ?? settings.automation.dailyDiscoveryTarget;
  const a = area || (await territoryArea(territory));
  const inds = industries.length ? industries : J(territory?.industries, []) || [];
  const stats = { found: 0, new: 0, duplicates: 0, outside: 0, qualifiedNew: 0, belowThreshold: 0, errors: [], providers: [], newLeadIds: [] };
  // New leads are verified/enriched/scored in small parallel batches: each real record may need a
  // website check and an MX lookup, so doing them one at a time makes large runs very slow.
  const BATCH = 6;
  let pending = [];
  const flush = async () => {
    if (!pending.length) return;
    const ids = pending; pending = [];
    const scores = await Promise.all(ids.map((id) => processLead(id, { fetchImpl }).catch((e) => { stats.errors.push(`lead ${id}: ${e.message}`); return null; })));
    ids.forEach((id, i) => { stats.newLeadIds.push(id); if (scores[i] && scores[i].score >= settings.automation.minQualityScore) stats.qualifiedNew++; else stats.belowThreshold++; });
  };
  for (const p of activeProviders(providers)) {
    for (const s of a.searches) {
      let recs;
      try { recs = await p.search({ center: s.center, radiusMi: s.radiusMi, industries: inds, limit: Math.max(60, target * 3) }, fetchImpl); }
      catch (e) { stats.errors.push(`${p.name}: ${e.message}`); continue; }
      if (p.name === 'google_places' && recs.requests) insert('costs', { category: 'data_provider', source: 'google_places', amount: recs.requests * gplaces.costPerRequest(), note: `Google Places ×${recs.requests} at $${gplaces.costPerRequest()}/request (estimate; set in Settings › Automation)` });
      stats.providers.push({ provider: p.name, results: recs.length, server: recs.server });
      if (recs.notes) stats.notes = [...(stats.notes || []), ...recs.notes];
      for (const rec of recs) {
        await new Promise((r) => setImmediate(r)); // keep the server responsive during long runs
        stats.found++;
        if (!a.contains({ ...rec, zip: rec.zip || nearestKnownZip(rec)?.zip })) { stats.outside++; continue; }
        if (rec.closed) {
          const dup = findDuplicate({ ...rec, zip: rec.zip || nearestKnownZip(rec)?.zip });
          if (dup && one('SELECT status FROM businesses WHERE id = ?', dup.id).status !== 'closed') { markClosed(dup.id, rec.closed, `provider:${rec.source}`); stats.closedDetected = (stats.closedDetected || 0) + 1; }
          continue;
        }
        const r = ingestRecord(rec, { territory, center: a.center, refLabel: a.label });
        if (!r) continue;
        if (!r.created) { stats.duplicates++; continue; }
        stats.new++;
        pending.push(r.leadId);
        if (pending.length >= BATCH) await flush();
        if (stats.qualifiedNew >= target) break;
      }
      await flush();
      if (stats.qualifiedNew >= target) break;
    }
  }
  await flush();
  if (territory) run('UPDATE territories SET last_run_at = ? WHERE id = ?', now(), territory.id);
  return stats;
}
