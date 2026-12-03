// OpenStreetMap via the Overpass API: real, openly licensed (ODbL) business listings.
// Attribution "© OpenStreetMap contributors" is shown wherever these records appear.
// Fair use: one query per discovery run, results cached in the database.
import { config } from '../config.js';
import { INDUSTRIES } from '../industries.js';

export const name = 'osm';
export const label = 'OpenStreetMap (Overpass API, ODbL)';
export const available = () => config.osmEnabled;

const BUSINESS_KEYS = ['shop', 'office', 'craft', 'healthcare', 'amenity', 'tourism', 'leisure'];
const SKIP_AMENITY = /^(parking|bench|waste_basket|toilets|fuel|atm|post_box|drinking_water|bicycle_parking|fountain|shelter|place_of_worship|school|university|townhall|police|fire_station|library|charging_station|vending_machine|recycling|telephone|grave_yard|parking_entrance|bus_station)$/;

export function buildQuery({ center, radiusMi, industries = [], limit = 200 }) {
  const meters = Math.min(80000, Math.round(radiusMi * 1609.34)); // Overpass gets slow beyond ~80 km
  const around = `around:${meters},${center.lat},${center.lng}`;
  let filters = [];
  if (industries.length) {
    for (const ind of INDUSTRIES.filter((i) => industries.includes(i.key)))
      for (const s of Object.values(ind.subs)) for (const t of s.osm) {
        const [k, v] = t.split('=');
        filters.push(v === '*' ? `["${k}"]` : `["${k}"="${v}"]`);
      }
  }
  if (!filters.length) filters = BUSINESS_KEYS.map((k) => `["${k}"]`);
  const parts = [...new Set(filters)].map((f) => `nwr${f}["name"](${around});`).join('');
  return `[out:json][timeout:60];(${parts});out center tags ${limit};`;
}

export function parse(el) {
  const t = el.tags || {};
  if (t.amenity && SKIP_AMENITY.test(t.amenity)) return null;
  const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
  if (!t.name || lat == null) return null;
  const tags = Object.fromEntries(BUSINESS_KEYS.filter((k) => t[k]).map((k) => [k, t[k]]));
  const start = (t.start_date || '').match(/^(\d{4})/);
  return {
    externalId: `osm:${el.type}/${el.id}`, name: t.name, description: t.description || '',
    address: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ') || null,
    city: t['addr:city'] || null, state: t['addr:state'] || null, zip: (t['addr:postcode'] || '').slice(0, 5) || null,
    lat, lng, phone: t.phone || t['contact:phone'] || null, website: t.website || t['contact:website'] || null,
    email: t.email || t['contact:email'] || null, osmTags: tags, foundedYear: start ? Number(start[1]) : null,
    source: 'osm', sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`, isDemo: false, signals: [], contacts: []
  };
}

export async function search(params, fetchImpl = fetch) {
  const q = buildQuery(params);
  const r = await fetchImpl(config.overpassUrl, {
    method: 'POST', body: new URLSearchParams({ data: q }),
    headers: { 'User-Agent': 'SkipAlphaBuzi/0.1 (lead discovery; respects Overpass fair use)' }, signal: AbortSignal.timeout(70000)
  });
  if (!r.ok) throw new Error(`Overpass HTTP ${r.status}`);
  const j = await r.json();
  return (j.elements || []).map(parse).filter(Boolean).slice(0, params.limit || 200);
}
