// SYNTHETIC DEMONSTRATION PROVIDER. Every record it returns is fictional and flagged
// isDemo: fictional names, *.example domains, 555-01xx phone numbers, and signals whose
// source is "Demo data generator". The UI badges these everywhere. Never use for real outreach.
import { haversineMi, nearestKnownZip, ZIP_CENTROIDS } from '../geo.js';
import { INDUSTRIES } from '../industries.js';

export const name = 'demo';
export const label = 'Demo data generator (synthetic)';
export const available = () => true;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

const PREFIX = ['Bluefinch', 'Copperleaf', 'Juniperline', 'Marigold Row', 'Quillfeather', 'Saltmarsh', 'Thistlebrook', 'Wrenfield', 'Amberfall', 'Brightwater', 'Cobalt Pine', 'Dovetail', 'Elmstead', 'Foxglove', 'Gladeview', 'Hollowell', 'Ironbark', 'Kestrel Point', 'Larkspur', 'Mossgate', 'Northwind', 'Orchard Lane', 'Pebblestone', 'Redbud', 'Silverbell', 'Tanager', 'Underhill', 'Verdant', 'Willowmere', 'Yellowtail'];
const NOUNS = {
  home_care: ['Home Care', 'Senior Care Partners', 'Caregiving Services'], medical_practice: ['Family Medicine', 'Urgent Care', 'Pediatrics'],
  dental: ['Dental Studio', 'Family Dentistry', 'Orthodontics'], therapy: ['Physical Therapy', 'Counseling Group', 'Chiropractic'],
  brokerage: ['Realty Group', 'Homes & Land', 'Real Estate Co.'], property_mgmt: ['Property Management', 'Rentals', 'Community Management'],
  general_contractor: ['Builders', 'Construction', 'Remodeling'], trades: ['Heating & Air', 'Plumbing', 'Electric', 'Roofing'],
  insurance: ['Insurance Agency', 'Insurance Group'], accounting: ['CPA Group', 'Tax & Bookkeeping'], advisory: ['Wealth Advisors', 'Mortgage'],
  law_firm: ['Law Group', 'Legal, PLLC', 'Attorneys'], consulting: ['Consulting', 'Staffing'],
  specialty_retail: ['Outfitters', 'Boutique', 'Supply Co.'], ecommerce: ['Online Goods', 'Market Co.'],
  restaurant: ['Kitchen', 'Grill', 'Cafe', 'BBQ'], lodging: ['Inn', 'Event Venue', 'Catering'],
  software: ['Software', 'Labs'], it_services: ['IT Services', 'Managed IT'],
  manufacturing: ['Fabrication', 'Manufacturing'], logistics: ['Logistics', 'Moving & Storage', 'Freight'],
  tutoring: ['Learning Center', 'Tutoring'], training: ['Academy', 'Early Learning'],
  charity: ['Community Foundation', 'Outreach Ministries', 'Neighborhood Association'],
  repair: ['Auto Repair', 'Collision Center', 'Tire & Service'], dealer: ['Motors', 'Auto Sales'],
  salon: ['Salon', 'Barber Co.', 'Nail Studio'], wellness: ['Fitness', 'Med Spa', 'Yoga Studio'], general: ['Services', 'Co.']
};
const STREETS = ['Glenwood Ave', 'Capital Blvd', 'New Bern Ave', 'Six Forks Rd', 'Falls of Neuse Rd', 'Hillsborough St', 'Poole Rd', 'Rock Quarry Rd', 'Atlantic Ave', 'Wake Forest Rd', 'Creedmoor Rd', 'Western Blvd', 'Garner Rd', 'Louisburg Rd', 'Tryon Rd'];
const TITLES = ['Owner', 'Founder & CEO', 'Practice Manager', 'Operations Director', 'General Manager', 'Office Manager'];
const FIRST = ['Alex', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Jamie', 'Avery', 'Quinn', 'Drew', 'Reese', 'Cameron'];
const LAST = ['Okafor', 'Nguyen', 'Patel', 'Garcia', 'Johnson', 'Kim', 'Bennett', 'Adeyemi', 'Rivera', 'Walsh', 'Chen', 'Brooks'];
const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const DAY = 86400e3;

function makeBusiness(r, i, tag, opts = {}) {
  const zips = Object.entries(ZIP_CENTROIDS);
  const [zip, c] = opts.zip ? [opts.zip, ZIP_CENTROIDS[opts.zip]] : pick(r, zips);
  // Raleigh-centered markets get more density, so the heatmap has real structure.
  const ind = opts.industry ? INDUSTRIES.find((x) => x.key === opts.industry) : pick(r, INDUSTRIES.slice(0, 13));
  const subKey = pick(r, Object.keys(ind.subs));
  const sub = ind.subs[subKey];
  const bizName = `${pick(r, PREFIX)} ${pick(r, NOUNS[subKey] || NOUNS.general)}`;
  const lat = c.lat + (r() - 0.5) * 0.06, lng = c.lng + (r() - 0.5) * 0.07;
  const ageYears = opts.newlyRegistered ? 0 : Math.floor(r() ** 1.6 * 30);
  const employees = Math.max(1, Math.round(r() ** 2.2 * 180));
  const hasSite = r() > 0.18;
  const domain = `${slug(bizName)}.example`;
  const siteYear = 2026 - Math.floor(r() ** 0.8 * 11);
  const tech = hasSite ? {
    https: r() > 0.22, mobileViewport: r() > 0.3, copyrightYear: siteYear, cms: r() > 0.5 ? `WordPress ${pick(r, ['4.9', '5.2', '6.4', '6.6'])}` : pick(r, ['Wix', 'Squarespace', 'Custom HTML', 'GoDaddy Builder']),
    onlineBooking: r() > 0.55, contactForm: r() > 0.35, responseMs: Math.round(400 + r() ** 2 * 5000)
  } : null;
  const observed = (maxDays) => new Date(Date.now() - Math.floor(r() * maxDays) * DAY).toISOString();
  const signals = [];
  if (opts.newlyRegistered) signals.push({ type: 'new_registration', detail: 'New entity filing (synthetic)', observedAt: observed(6), confidence: 0.9 });
  if (r() < 0.12) signals.push({ type: 'hiring', detail: `Posted ${1 + Math.floor(r() * 4)} open roles incl. admin/office staff (synthetic)`, observedAt: observed(30) });
  if (r() < 0.06) signals.push({ type: 'expansion', detail: 'Announced a second location (synthetic)', observedAt: observed(60) });
  if (r() < 0.04) signals.push({ type: 'new_location', detail: 'Opened a new location (synthetic)', observedAt: observed(45) });
  if (r() < 0.025) signals.push({ type: 'funding', detail: 'Announced a small funding round (synthetic)', observedAt: observed(90) });
  if (r() < 0.03) signals.push({ type: 'leadership_change', detail: 'New general manager announced (synthetic)', observedAt: observed(60) });
  if (r() < 0.025) signals.push({ type: 'recommendation_request', detail: 'Posted asking for recommendations for a web/automation provider (synthetic)', observedAt: observed(20), confidence: 0.7 });
  if (r() < 0.01) signals.push({ type: 'procurement', detail: 'Issued an RFQ for scheduling software (synthetic)', observedAt: observed(25), confidence: 0.8 });
  if (r() < 0.05) signals.push({ type: 'operational_challenge', detail: 'Job post mentions "drowning in phone scheduling" (synthetic)', observedAt: observed(40) });
  const contacts = [];
  if (r() < 0.55) { const fn = pick(r, FIRST), ln = pick(r, LAST); contacts.push({ name: `${fn} ${ln}`, title: pick(r, TITLES), email: `${fn.toLowerCase()}@${domain}`, source: 'Demo data generator' }); }
  return {
    externalId: `demo:${tag}:${i}`, name: bizName, description: `${sub.label} serving ${c.city} (synthetic demo business).`,
    address: `${100 + Math.floor(r() * 9800)} ${pick(r, STREETS)}`, city: c.city, county: c.county, state: 'NC', zip, lat, lng,
    phone: `(919) 555-01${String(Math.floor(r() * 100)).padStart(2, '0')}`, website: hasSite ? `https://${domain}` : null,
    email: r() < 0.5 ? `info@${domain}` : null, naics: sub.naics, employees, employeesBasis: 'estimate', revenue: Math.round(employees * (60 + r() * 90)) * 1000, revenueBasis: 'estimate',
    foundedYear: 2026 - ageYears, locations: r() < 0.15 ? 2 + Math.floor(r() * 3) : 1, tech, signals, contacts,
    source: 'demo', sourceUrl: null, isDemo: true
  };
}

let universe;
function base() {
  if (universe) return universe;
  const r = rng(42);
  universe = Array.from({ length: 520 }, (_, i) => makeBusiness(r, i, 'base'));
  return universe;
}
/** A handful of "newly registered" synthetic businesses appear each day so daily discovery has new supply. */
function daily(dayNumber) {
  const r = rng(1000 + dayNumber);
  return Array.from({ length: 6 }, (_, i) => makeBusiness(r, i, `d${dayNumber}`, { newlyRegistered: true }));
}

export async function search({ center, radiusMi = 25, industries = [], limit = 50 }) {
  const today = Math.floor(Date.now() / DAY);
  const pool = [...base(), ...daily(today), ...daily(today - 1), ...daily(today - 2)];
  return pool
    .filter((b) => !industries.length || industries.includes(classifyQuick(b)))
    .map((b) => ({ ...b, _d: haversineMi(center, b) }))
    .filter((b) => b._d <= radiusMi)
    .sort((a, b) => a._d - b._d)
    .slice(0, limit)
    .map(({ _d, ...b }) => ({ ...b, zip: b.zip || nearestKnownZip(b)?.zip }));
}
// NAICS-based so the filter agrees with industries.classify()
function classifyQuick(b) {
  for (const ind of INDUSTRIES) for (const s of Object.values(ind.subs)) if (s.naics && s.naics === b.naics) return ind.key;
  return 'smb_other';
}
export const _demoUniverse = () => base();
