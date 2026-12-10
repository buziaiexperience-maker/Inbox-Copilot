// Google Places API (New). Requires GOOGLE_PLACES_API_KEY. Terms of service: place IDs may
// be stored indefinitely; other Places content is cached at most 30 days, so records from
// this provider get cache_expires_at and are refreshed (or dropped) by the refresh job.
import { config } from '../config.js';
import { INDUSTRIES, industryLabel } from '../industries.js';
import { tileCircle } from '../geo.js';
import { getSettings } from '../db.js';

export const name = 'google_places';
export const label = 'Google Places API (New)';
export const available = () => Boolean(config.googlePlacesKey);
export const COST_PER_REQUEST = 0.035; // default only: USD, Nearby/Text Search (Pro fields) list price
/** Price used for cost tracking: Settings › Automation (googleCostPerRequest), falling back to the list price. */
export function costPerRequest() {
  const v = Number(getSettings().automation?.googleCostPerRequest);
  return Number.isFinite(v) && v >= 0 ? v : COST_PER_REQUEST;
}
const FIELDS = 'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.websiteUri,places.nationalPhoneNumber,places.businessStatus,places.addressComponents,places.primaryTypeDisplayName';

export function parse(p) {
  // Closed places are returned flagged so an existing record can be marked closed; new closed places are skipped.
  const closed = p.businessStatus === 'CLOSED_PERMANENTLY' ? 'Permanently closed (Google Places)' : null;
  if (p.businessStatus && p.businessStatus !== 'OPERATIONAL' && !closed) return null;
  const comp = (type) => p.addressComponents?.find((c) => c.types?.includes(type));
  return {
    externalId: `gplaces:${p.id}`, name: p.displayName?.text || '', description: p.primaryTypeDisplayName?.text || '',
    address: p.formattedAddress || null, city: comp('locality')?.longText || null, state: comp('administrative_area_level_1')?.shortText || null,
    county: comp('administrative_area_level_2')?.longText?.replace(/ County$/, '') || null, zip: comp('postal_code')?.longText || null,
    lat: p.location?.latitude, lng: p.location?.longitude, phone: p.nationalPhoneNumber || null, website: p.websiteUri || null,
    googleTypes: p.types || [], source: 'google_places', sourceUrl: `https://www.google.com/maps/place/?q=place_id:${p.id}`,
    cacheDays: 30, isDemo: false, signals: [], contacts: [], closed
  };
}

// Place types the Places API (New) rejected ("Unsupported types: …"). Learned at runtime and
// skipped from then on, so one outdated type never blocks a whole search.
export const unsupportedTypes = new Set();

// Google caps a search circle at 50 km (31 mi) and returns at most 20 places per request, so
// larger areas are covered with several smaller searches (each still capped at 20 results).
export const MAX_RADIUS_MI = 30;
export const MAX_TILES = 25;
export async function search({ center, radiusMi, industries = [], limit = 20 }, fetchImpl = fetch) {
  const tiles = tileCircle(center, radiusMi, MAX_RADIUS_MI);
  const use = tiles.slice(0, MAX_TILES);
  const out = [], seen = new Set(), notes = new Set();
  let requests = 0;
  for (const t of use) {
    const part = await searchOne({ center: t.center, radiusMi: t.radiusMi, industries, limit }, fetchImpl);
    requests += part.requests;
    (part.notes || []).forEach((n) => notes.add(n));
    for (const r of part) if (!seen.has(r.externalId)) { seen.add(r.externalId); out.push(r); }
  }
  if (tiles.length > 1) notes.add(`Google Places: covered ${radiusMi} mi with ${use.length} searches of up to ${MAX_RADIUS_MI} mi${tiles.length > use.length ? ` (limited to ${MAX_TILES} of ${tiles.length} needed — coverage is partial; use a smaller radius or split the territory)` : ''}. Each search returns at most 20 places.`);
  out.requests = requests;
  if (notes.size) out.notes = [...notes];
  return out;
}

async function searchOne({ center, radiusMi, industries = [], limit = 20 }, fetchImpl = fetch) {
  const headers = { 'Content-Type': 'application/json', 'X-Goog-Api-Key': config.googlePlacesKey, 'X-Goog-FieldMask': FIELDS };
  const circle = { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: Math.min(50000, radiusMi * 1609.34) } };
  const inds = INDUSTRIES.filter((i) => !industries.length || industries.includes(i.key));
  const out = [], notes = [];
  let requests = 0; // successful (billable) calls only
  const call = async (method, body) => {
    const r = await fetchImpl(`https://places.googleapis.com/v1/places:${method}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    if (!r.ok) { const text = await r.text(); throw Object.assign(new Error(`Google Places HTTP ${r.status}: ${text.slice(0, 200)}`), { status: r.status, body: text }); }
    requests++;
    return ((await r.json()).places || []).map(parse).filter(Boolean);
  };
  const usable = (i) => Object.values(i.subs).flatMap((s) => s.google).filter((t) => !unsupportedTypes.has(t));

  // One Nearby Search for all chosen industries; drop any type Google rejects and retry.
  for (let attempt = 0; attempt < 8; attempt++) {
    const types = [...new Set(inds.flatMap(usable))].slice(0, 50);
    if (!types.length) break;
    try { out.push(...(await call('searchNearby', { includedTypes: types, maxResultCount: Math.min(20, limit), locationRestriction: circle }))); break; }
    catch (e) {
      const m = e.status === 400 && /Unsupported types?:\s*([^."]+)/i.exec(e.body || '');
      if (!m) throw e;
      const bad = m[1].split(/[,\s]+/).map((t) => t.trim()).filter(Boolean);
      if (!bad.length || bad.every((t) => unsupportedTypes.has(t))) throw e;
      bad.forEach((t) => unsupportedTypes.add(t));
      notes.push(`Google Places: skipped unsupported place types ${bad.join(', ')}`);
    }
  }
  // Chosen industries with no usable type (e.g. home care, property management) use Text Search.
  for (const i of industries.length ? inds.filter((x) => !usable(x).length) : [])
    out.push(...(await call('searchText', { textQuery: industryLabel(i.key), pageSize: Math.min(20, limit), locationBias: circle })));
  out.requests = requests;
  if (notes.length) out.notes = notes;
  return out;
}
