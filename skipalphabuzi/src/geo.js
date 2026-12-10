// Geographic primitives: distance, bounding boxes, polygons, ZIP centroids, clustering.
import { config } from './config.js';

export const RADIUS_OPTIONS = [5, 10, 15, 25, 50, 100];
const R_MI = 3958.8;
const rad = (d) => (d * Math.PI) / 180;

export function haversineMi(a, b) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_MI * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Cover a circle of radiusMi with smaller circles of at most tileMi, for providers that cap the
 * search radius. Tiles sit on a square grid with spacing tileMi*sqrt(2), so neighbouring tiles
 * overlap enough to leave no gaps; tiles whose square misses the circle are dropped.
 */
export function tileCircle(center, radiusMi, tileMi) {
  if (radiusMi <= tileMi) return [{ center, radiusMi }];
  const step = tileMi * Math.SQRT2, half = step / 2;
  const n = Math.ceil(radiusMi / step + 0.5);
  const milesPerLng = 69.0 * Math.max(0.01, Math.cos(rad(center.lat)));
  const tiles = [];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const x = i * step, y = j * step;
    // Closest point of this tile's square to the centre: keep the tile if it is inside the circle.
    const cx = Math.max(Math.abs(x) - half, 0), cy = Math.max(Math.abs(y) - half, 0);
    if (Math.hypot(cx, cy) > radiusMi) continue;
    tiles.push({ center: { lat: center.lat + y / 69.0, lng: center.lng + x / milesPerLng }, radiusMi: tileMi });
  }
  return tiles;
}

/** Bounding box used as an index-friendly pre-filter before the exact distance check. */
export function bbox({ lat, lng }, radiusMi) {
  const dLat = radiusMi / 69.0;
  const dLng = radiusMi / (69.0 * Math.max(0.01, Math.cos(rad(lat))));
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}

/** Ray-casting point-in-polygon. polygon: [[lng, lat], ...] (GeoJSON order). */
export function pointInPolygon({ lat, lng }, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Approximate ZIP centroids for the default Research Triangle (NC) market. Used to resolve
// ZIP searches offline and to seed demo data. They are approximate (±1 mi) and labeled as
// such; other ZIPs are resolved live through api.zippopotam.us.
export const ZIP_CENTROIDS = {
  '27601': { lat: 35.7727, lng: -78.6389, city: 'Raleigh', county: 'Wake' },
  '27603': { lat: 35.7097, lng: -78.664, city: 'Raleigh', county: 'Wake' },
  '27604': { lat: 35.8195, lng: -78.5626, city: 'Raleigh', county: 'Wake' },
  '27605': { lat: 35.7905, lng: -78.6532, city: 'Raleigh', county: 'Wake' },
  '27606': { lat: 35.7647, lng: -78.7105, city: 'Raleigh', county: 'Wake' },
  '27607': { lat: 35.8017, lng: -78.6887, city: 'Raleigh', county: 'Wake' },
  '27608': { lat: 35.8075, lng: -78.6464, city: 'Raleigh', county: 'Wake' },
  '27609': { lat: 35.8484, lng: -78.6326, city: 'Raleigh', county: 'Wake' },
  '27610': { lat: 35.7448, lng: -78.5655, city: 'Raleigh', county: 'Wake' },
  '27612': { lat: 35.8526, lng: -78.7083, city: 'Raleigh', county: 'Wake' },
  '27613': { lat: 35.925, lng: -78.711, city: 'Raleigh', county: 'Wake' },
  '27614': { lat: 35.9465, lng: -78.6216, city: 'Raleigh', county: 'Wake' },
  '27615': { lat: 35.8888, lng: -78.6393, city: 'Raleigh', county: 'Wake' },
  '27616': { lat: 35.8668, lng: -78.5383, city: 'Raleigh', county: 'Wake' },
  '27617': { lat: 35.9068, lng: -78.7726, city: 'Raleigh', county: 'Wake' },
  '27529': { lat: 35.655, lng: -78.5865, city: 'Garner', county: 'Wake' },
  '27545': { lat: 35.7856, lng: -78.4865, city: 'Knightdale', county: 'Wake' },
  '27591': { lat: 35.7814, lng: -78.3826, city: 'Wendell', county: 'Wake' },
  '27597': { lat: 35.8343, lng: -78.3196, city: 'Zebulon', county: 'Wake' },
  '27587': { lat: 35.9811, lng: -78.5397, city: 'Wake Forest', county: 'Wake' },
  '27511': { lat: 35.7637, lng: -78.7795, city: 'Cary', county: 'Wake' },
  '27513': { lat: 35.8018, lng: -78.8023, city: 'Cary', county: 'Wake' },
  '27519': { lat: 35.8137, lng: -78.8889, city: 'Cary', county: 'Wake' },
  '27502': { lat: 35.7224, lng: -78.841, city: 'Apex', county: 'Wake' },
  '27560': { lat: 35.859, lng: -78.8268, city: 'Morrisville', county: 'Wake' },
  '27526': { lat: 35.5476, lng: -78.8018, city: 'Fuquay-Varina', county: 'Wake' },
  '27520': { lat: 35.615, lng: -78.466, city: 'Clayton', county: 'Johnston' },
  '27701': { lat: 35.997, lng: -78.8986, city: 'Durham', county: 'Durham' },
  '27703': { lat: 35.958, lng: -78.813, city: 'Durham', county: 'Durham' },
  '27514': { lat: 35.92, lng: -79.0373, city: 'Chapel Hill', county: 'Orange' }
};

const zipCache = new Map();
/** Resolve a US ZIP to an approximate centroid. Returns null when it can't be resolved. */
export async function resolveZip(zip, fetchImpl = fetch) {
  zip = String(zip || '').trim().slice(0, 5);
  if (!/^\d{5}$/.test(zip)) return null;
  if (ZIP_CENTROIDS[zip]) return { zip, ...ZIP_CENTROIDS[zip], state: 'NC', basis: 'approximate ZIP centroid (bundled table)' };
  if (zipCache.has(zip)) return zipCache.get(zip);
  try {
    const r = await fetchImpl(`https://api.zippopotam.us/us/${zip}`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = await r.json();
    const p = j.places?.[0];
    if (!p) return null;
    const out = { zip, lat: Number(p.latitude), lng: Number(p.longitude), city: p['place name'], state: p['state abbreviation'], county: null, basis: 'approximate ZIP centroid (zippopotam.us)' };
    zipCache.set(zip, out);
    return out;
  } catch {
    return null;
  }
}

/** Nearest bundled ZIP for a coordinate (used to label demo/OSM records missing a ZIP). */
export function nearestKnownZip(pt) {
  let best = null, bestD = Infinity;
  for (const [zip, c] of Object.entries(ZIP_CENTROIDS)) {
    const d = haversineMi(pt, c);
    if (d < bestD) { bestD = d; best = { zip, ...c }; }
  }
  return bestD < 8 ? best : null;
}

/**
 * Grid clustering for "high-opportunity clusters". Groups points into ~cellMi cells and
 * returns cells ranked by summed opportunity weight.
 */
export function gridClusters(points, cellMi = 2, minCount = 3) {
  const cells = new Map();
  for (const p of points) {
    if (p.lat == null || p.lng == null) continue;
    const dLat = cellMi / 69, dLng = cellMi / (69 * Math.cos(rad(p.lat)));
    const key = `${Math.floor(p.lat / dLat)}:${Math.floor(p.lng / dLng)}`;
    const c = cells.get(key) || { count: 0, weight: 0, lat: 0, lng: 0, ids: [] };
    c.count++; c.weight += p.weight || 0; c.lat += p.lat; c.lng += p.lng; c.ids.push(p.id);
    cells.set(key, c);
  }
  return [...cells.values()]
    .filter((c) => c.count >= minCount)
    .map((c) => ({ count: c.count, weight: Math.round(c.weight), lat: c.lat / c.count, lng: c.lng / c.count, ids: c.ids, nearZip: nearestKnownZip({ lat: c.lat / c.count, lng: c.lng / c.count })?.zip || null }))
    .sort((a, b) => b.weight - a.weight);
}

export const geoConfig = () => ({ radiusOptions: RADIUS_OPTIONS, liveZipLookup: config.osmEnabled });
