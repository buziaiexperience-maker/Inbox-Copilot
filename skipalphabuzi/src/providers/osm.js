// OpenStreetMap via the Overpass API: real, openly licensed (ODbL) business listings.
// Attribution "© OpenStreetMap contributors" is shown wherever these records appear.
// Fair use: one query per discovery run, results cached in the database.
import { config } from '../config.js';
import { INDUSTRIES } from '../industries.js';
import { tileCircle } from '../geo.js';

export const name = 'osm';
export const label = 'OpenStreetMap (Overpass API, ODbL)';
export const available = () => config.osmEnabled;

const BUSINESS_KEYS = ['shop', 'office', 'craft', 'healthcare', 'amenity', 'tourism', 'leisure'];
const SKIP_AMENITY = /^(parking|bench|waste_basket|toilets|fuel|atm|post_box|drinking_water|bicycle_parking|fountain|shelter|place_of_worship|school|university|townhall|police|fire_station|library|charging_station|vending_machine|recycling|telephone|grave_yard|parking_entrance|bus_station)$/;

/**
 * Lightweight Overpass query: one clause per OSM key (values combined in a single regex) over a
 * bounding box, which public servers answer far faster than many separate radius searches.
 * Results are trimmed to the exact circle afterwards by the discovery engine.
 */
// Public Overpass servers struggle with very large boxes, so wider searches are split into tiles.
export const MAX_RADIUS_MI = 50;
export function buildQuery({ center, radiusMi, industries = [], limit = 200 }) {
  const r = Math.min(MAX_RADIUS_MI, radiusMi); // larger areas are tiled by search()
  const dLat = r / 69, dLng = r / (69 * Math.cos((center.lat * Math.PI) / 180));
  const bbox = [center.lat - dLat, center.lng - dLng, center.lat + dLat, center.lng + dLng].map((x) => x.toFixed(5)).join(',');
  const byKey = new Map();
  if (industries.length) {
    for (const ind of INDUSTRIES.filter((i) => industries.includes(i.key)))
      for (const s of Object.values(ind.subs)) for (const t of s.osm) {
        const [k, v] = t.split('=');
        if (!byKey.has(k)) byKey.set(k, new Set());
        byKey.get(k).add(v);
      }
  }
  if (!byKey.size) for (const k of BUSINESS_KEYS) byKey.set(k, new Set(['*']));
  const esc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const clauses = [...byKey].map(([k, vals]) => (vals.has('*') ? `nwr["${k}"]["name"](${bbox});` : `nwr["${k}"~"^(${[...vals].map(esc).join('|')})$"]["name"](${bbox});`));
  return `[out:json][timeout:180][maxsize:268435456];(${clauses.join('')});out center tags ${Math.max(limit, 400)};`;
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

// Public Overpass instances. If one refuses, is overloaded or unreachable, the next is tried.
export const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const endpoints = () => [...new Set([config.overpassUrl, ...MIRRORS])];
const UA = 'SkipAlphaBuzi/0.1 (local business discovery; low volume; respects Overpass fair use)';

/** Turn Node's opaque "fetch failed" into the real reason (DNS, reset, TLS, timeout…). */
export function describeError(e) {
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'timed out';
  const c = e?.cause;
  const code = c?.code || c?.errno || '';
  const msg = c?.message || e?.message || String(e);
  return [code, msg].filter(Boolean).join(': ').slice(0, 160);
}

async function post(url, query, fetchImpl, timeoutMs) {
  const r = await fetchImpl(url, {
    method: 'POST', body: new URLSearchParams({ data: query }),
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs)
  });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  const text = await r.text();
  try { return JSON.parse(text); }
  catch {
    // Overpass error pages carry the reason in <p><strong>Error</strong>: … </p>
    const m = text.match(/Error<\/strong>:\s*([^<]{1,160})/i) || text.match(/<title>([^<]{1,100})<\/title>/i);
    throw new Error(m ? `server said: ${m[1].trim()}` : `not JSON (${text.slice(0, 60).replace(/\s+/g, ' ')})`);
  }
}

export async function search(params, fetchImpl = fetch) {
  const tiles = tileCircle(params.center, params.radiusMi, MAX_RADIUS_MI);
  if (tiles.length === 1) return searchOne(params, fetchImpl);
  const out = [], seen = new Set(), notes = [];
  for (const t of tiles) {
    const part = await searchOne({ ...params, center: t.center, radiusMi: t.radiusMi }, fetchImpl);
    notes.push(...(part.notes || []));
    out.server = part.server;
    for (const r of part) if (!seen.has(r.externalId)) { seen.add(r.externalId); out.push(r); }
  }
  out.notes = [...notes, `OpenStreetMap: covered ${params.radiusMi} mi with ${tiles.length} searches of up to ${MAX_RADIUS_MI} mi.`];
  return out;
}

async function searchOne(params, fetchImpl = fetch) {
  const q = buildQuery(params);
  const failures = [];
  for (const url of endpoints()) {
    try {
      const j = await post(url, q, fetchImpl, 190000);
      const out = (j.elements || []).map(parse).filter(Boolean).slice(0, params.limit || 200);
      out.server = new URL(url).host;
      if (failures.length) out.notes = [`OpenStreetMap: used ${out.server} after ${failures.join('; ')}`];
      return out;
    } catch (e) {
      failures.push(`${new URL(url).host} ${e.status ? `HTTP ${e.status}` : describeError(e)}`);
    }
  }
  throw new Error(`all OpenStreetMap servers failed — ${failures.join('; ')}`);
}

/** Connectivity check for the Go live / Territories page: a tiny query against each server. */
export async function ping(fetchImpl = fetch) {
  const q = '[out:json][timeout:15];node(around:200,35.7796,-78.6382)["amenity"];out ids 1;';
  return Promise.all(endpoints().map(async (url) => {
    const t0 = Date.now();
    try { await post(url, q, fetchImpl, 20000); return { server: new URL(url).host, ok: true, ms: Date.now() - t0 }; }
    catch (e) { return { server: new URL(url).host, ok: false, ms: Date.now() - t0, error: e.status ? `HTTP ${e.status}` : describeError(e) }; }
  }));
}
