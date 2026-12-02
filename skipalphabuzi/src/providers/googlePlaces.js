// Google Places API (New). Requires GOOGLE_PLACES_API_KEY. Terms of service: place IDs may
// be stored indefinitely; other Places content is cached at most 30 days, so records from
// this provider get cache_expires_at and are refreshed (or dropped) by the refresh job.
import { config } from '../config.js';
import { INDUSTRIES, industryLabel } from '../industries.js';

export const name = 'google_places';
export const label = 'Google Places API (New)';
export const available = () => Boolean(config.googlePlacesKey);
export const COST_PER_REQUEST = 0.035; // USD, Nearby/Text Search (Pro fields), list price — verify against your billing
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

export async function search({ center, radiusMi, industries = [], limit = 20 }, fetchImpl = fetch) {
  const headers = { 'Content-Type': 'application/json', 'X-Goog-Api-Key': config.googlePlacesKey, 'X-Goog-FieldMask': FIELDS };
  const circle = { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: Math.min(50000, radiusMi * 1609.34) } };
  const types = [...new Set(INDUSTRIES.filter((i) => !industries.length || industries.includes(i.key)).flatMap((i) => Object.values(i.subs).flatMap((s) => s.google)))];
  const calls = [];
  if (types.length) calls.push(['searchNearby', { includedTypes: types.slice(0, 50), maxResultCount: Math.min(20, limit), locationRestriction: circle }]);
  // Industries without Places types (e.g. home care, property management) go through text search.
  for (const k of industries.filter((k) => !INDUSTRIES.find((i) => i.key === k)?.subs || Object.values(INDUSTRIES.find((i) => i.key === k).subs).every((s) => !s.google.length)))
    calls.push(['searchText', { textQuery: industryLabel(k), pageSize: Math.min(20, limit), locationBias: circle }]);
  const out = [];
  for (const [method, body] of calls) {
    const r = await fetchImpl(`https://places.googleapis.com/v1/places:${method}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`Google Places HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    out.push(...((await r.json()).places || []).map(parse).filter(Boolean));
  }
  out.requests = calls.length;
  return out;
}
