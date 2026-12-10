// Industry taxonomy: categories, subcategories, NAICS prefixes, and the tags each data
// provider uses, so every record can be classified the same way regardless of source.

export const INDUSTRIES = [
  { key: 'healthcare', label: 'Healthcare & home care', naics: ['62'], subs: {
      home_care: { label: 'Home health care', naics: '621610', kw: ['home care', 'home health', 'caregiver', 'senior care', 'hospice'], osm: ['healthcare=home_care'], google: [] },
      medical_practice: { label: 'Physician / medical practice', naics: '621111', kw: ['clinic', 'medical', 'physician', 'family practice', 'urgent care', 'pediatrics'], osm: ['amenity=clinic', 'amenity=doctors', 'healthcare=doctor'], google: ['doctor', 'medical_clinic'] },
      dental: { label: 'Dental office', naics: '621210', kw: ['dental', 'dentist', 'orthodont'], osm: ['amenity=dentist'], google: ['dentist', 'dental_clinic'] },
      therapy: { label: 'Physical / mental health therapy', naics: '621340', kw: ['physical therapy', 'chiropract', 'counseling', 'therapy'], osm: ['healthcare=physiotherapist', 'healthcare=psychotherapist'], google: ['physiotherapist', 'chiropractor'] } } },
  { key: 'real_estate', label: 'Real estate & property management', naics: ['531'], subs: {
      brokerage: { label: 'Real estate brokerage', naics: '531210', kw: ['realty', 'real estate', 'realtor', 'homes'], osm: ['office=estate_agent'], google: ['real_estate_agency'] },
      property_mgmt: { label: 'Property management', naics: '531311', kw: ['property management', 'apartments', 'rentals', 'hoa'], osm: ['office=property_management'], google: [] } } },
  { key: 'construction', label: 'Construction & contracting', naics: ['23'], subs: {
      general_contractor: { label: 'General contractor', naics: '236118', kw: ['construction', 'builders', 'contracting', 'remodel', 'renovation'], osm: ['craft=builder', 'office=construction_company'], google: ['general_contractor'] },
      trades: { label: 'Specialty trades (HVAC, plumbing, electrical, roofing)', naics: '2382', kw: ['hvac', 'plumbing', 'electric', 'roofing', 'heating', 'air conditioning'], osm: ['craft=plumber', 'craft=electrician', 'craft=hvac', 'craft=roofer'], google: ['plumber', 'electrician', 'roofing_contractor'] } } },
  { key: 'financial', label: 'Financial services & insurance', naics: ['52'], subs: {
      insurance: { label: 'Insurance agency', naics: '524210', kw: ['insurance', 'agency'], osm: ['office=insurance'], google: ['insurance_agency'] },
      accounting: { label: 'Accounting & tax', naics: '541211', kw: ['cpa', 'accounting', 'tax', 'bookkeeping'], osm: ['office=accountant', 'office=tax_advisor'], google: ['accounting'] },
      advisory: { label: 'Financial advisory & lending', naics: '523930', kw: ['financial', 'wealth', 'mortgage', 'lending', 'credit union'], osm: ['office=financial', 'amenity=bank'], google: ['bank', 'finance'] } } },
  { key: 'legal', label: 'Legal & professional services', naics: ['5411', '5416'], subs: {
      law_firm: { label: 'Law firm', naics: '541110', kw: ['law', 'attorney', 'legal', 'esq'], osm: ['office=lawyer'], google: ['lawyer'] },
      consulting: { label: 'Consulting & professional services', naics: '541611', kw: ['consulting', 'consultants', 'advisors', 'staffing'], osm: ['office=consulting', 'office=employment_agency'], google: [] } } },
  { key: 'retail', label: 'Retail & e-commerce', naics: ['44', '45'], subs: {
      specialty_retail: { label: 'Specialty retail', naics: '4599', kw: ['boutique', 'shop', 'store', 'outfitters'], osm: ['shop=*'], google: ['store', 'clothing_store'] },
      ecommerce: { label: 'E-commerce', naics: '455', kw: ['online store', 'ecommerce', 'shopify'], osm: [], google: [] } } },
  { key: 'hospitality', label: 'Restaurants & hospitality', naics: ['72'], subs: {
      restaurant: { label: 'Restaurant', naics: '722511', kw: ['restaurant', 'grill', 'kitchen', 'bistro', 'cafe', 'pizza', 'bbq'], osm: ['amenity=restaurant', 'amenity=cafe', 'amenity=fast_food'], google: ['restaurant', 'cafe'] },
      lodging: { label: 'Lodging & events', naics: '721110', kw: ['hotel', 'inn', 'event venue', 'catering'], osm: ['tourism=hotel', 'tourism=guest_house'], google: ['lodging'] } } },
  { key: 'technology', label: 'Technology & software', naics: ['5112', '5415', '518'], subs: {
      software: { label: 'Software / SaaS', naics: '513210', kw: ['software', 'saas', 'app', 'platform'], osm: ['office=it', 'office=software'], google: [] },
      it_services: { label: 'IT services & MSP', naics: '541512', kw: ['it services', 'managed services', 'tech support', 'networking'], osm: ['office=it'], google: [] } } },
  { key: 'manufacturing', label: 'Manufacturing & logistics', naics: ['31', '32', '33', '48', '49'], subs: {
      manufacturing: { label: 'Manufacturing', naics: '33', kw: ['manufacturing', 'fabrication', 'machining', 'industries'], osm: ['man_made=works', 'industrial=*'], google: [] },
      logistics: { label: 'Logistics & trucking', naics: '484', kw: ['logistics', 'trucking', 'freight', 'moving', 'courier'], osm: ['office=logistics', 'shop=storage_rental'], google: ['moving_company', 'storage'] } } },
  { key: 'education', label: 'Education & training', naics: ['61'], subs: {
      tutoring: { label: 'Tutoring & test prep', naics: '611691', kw: ['tutoring', 'learning center', 'academy', 'test prep'], osm: ['amenity=prep_school'], google: [] },
      training: { label: 'Training & childcare', naics: '611430', kw: ['training', 'driving school', 'daycare', 'preschool', 'childcare'], osm: ['amenity=driving_school', 'amenity=kindergarten', 'amenity=childcare'], google: ['preschool'] } } },
  { key: 'nonprofit', label: 'Nonprofit organizations', naics: ['8131', '8132', '8133', '8134'], subs: {
      charity: { label: 'Charity & community organization', naics: '813319', kw: ['foundation', 'nonprofit', 'ministries', 'community', 'association'], osm: ['office=ngo', 'office=association', 'office=charity'], google: [] } } },
  { key: 'automotive', label: 'Automotive services', naics: ['8111', '4411'], subs: {
      repair: { label: 'Auto repair & body shop', naics: '811111', kw: ['auto repair', 'automotive', 'collision', 'tire', 'transmission', 'body shop'], osm: ['shop=car_repair', 'shop=tyres'], google: ['car_repair'] },
      dealer: { label: 'Auto dealer', naics: '441110', kw: ['motors', 'auto sales', 'dealership'], osm: ['shop=car'], google: ['car_dealer'] } } },
  { key: 'beauty', label: 'Beauty & wellness', naics: ['8121', '71394'], subs: {
      salon: { label: 'Salon & barber', naics: '812112', kw: ['salon', 'barber', 'hair', 'nails', 'lashes'], osm: ['shop=hairdresser', 'shop=beauty'], google: ['hair_salon', 'beauty_salon'] },
      wellness: { label: 'Spa, fitness & wellness', naics: '713940', kw: ['spa', 'fitness', 'yoga', 'gym', 'massage', 'med spa', 'wellness'], osm: ['leisure=fitness_centre', 'shop=massage'], google: ['gym', 'spa'] } } },
  { key: 'smb_other', label: 'Other small & medium businesses', naics: [], subs: {
      general: { label: 'General small business', naics: '', kw: [], osm: [], google: [] } } }
];

export const INDUSTRY_KEYS = INDUSTRIES.map((i) => i.key);
// Never return empty: records from imports/webhooks may lack an industry.
export const industryLabel = (k) => INDUSTRIES.find((i) => i.key === k)?.label || k || 'Other business';
export const subLabel = (ind, sub) => INDUSTRIES.find((i) => i.key === ind)?.subs?.[sub]?.label || sub || 'Local business';

/** Match a free-text phrase ("healthcare", "construction companies", "dentists") to an industry key. */
export function matchIndustry(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return null;
  for (const ind of INDUSTRIES) {
    if (t.includes(ind.key.replace('_', ' ')) || ind.label.toLowerCase().split(/[ &,]+/).some((w) => w.length > 4 && t.includes(w.replace(/s$/, '')))) return ind.key;
    for (const s of Object.values(ind.subs)) if (s.kw.some((k) => t.includes(k))) return ind.key;
  }
  return null;
}

/**
 * Classify a business from provider data. Returns { industry, subindustry, naics, confidence, basis }.
 * Order of evidence: provider NAICS > provider category tags > name/description keywords.
 */
export function classify({ name = '', description = '', naics = '', osmTags = {}, googleTypes = [] }) {
  if (naics) {
    for (const ind of INDUSTRIES) {
      for (const [sk, s] of Object.entries(ind.subs)) if (s.naics && String(naics).startsWith(s.naics)) return { industry: ind.key, subindustry: sk, naics: String(naics), confidence: 0.95, basis: 'provider NAICS code' };
      if (ind.naics.some((p) => String(naics).startsWith(p))) return { industry: ind.key, subindustry: Object.keys(ind.subs)[0], naics: String(naics), confidence: 0.85, basis: 'provider NAICS code (sector)' };
    }
  }
  const tagPairs = Object.entries(osmTags).map(([k, v]) => `${k}=${v}`);
  for (const ind of INDUSTRIES) for (const [sk, s] of Object.entries(ind.subs)) {
    if (s.osm.some((t) => tagPairs.includes(t) || (t.endsWith('=*') && tagPairs.some((p) => p.startsWith(t.slice(0, -1)))))) {
      // shop=* is broad: let keywords refine before settling on retail
      if (!(sk === 'specialty_retail' && keywordMatch(`${name} ${description}`))) return { industry: ind.key, subindustry: sk, naics: s.naics, confidence: 0.8, basis: 'OpenStreetMap category tag' };
    }
    if (s.google.some((g) => googleTypes.includes(g))) return { industry: ind.key, subindustry: sk, naics: s.naics, confidence: 0.8, basis: 'Google Places type' };
  }
  const kw = keywordMatch(`${name} ${description}`);
  if (kw) return { ...kw, confidence: 0.6, basis: 'name/description keywords (AI inference)' };
  return { industry: 'smb_other', subindustry: 'general', naics: '', confidence: 0.3, basis: 'unclassified' };
}

function keywordMatch(text) {
  const t = text.toLowerCase();
  for (const ind of INDUSTRIES) for (const [sk, s] of Object.entries(ind.subs)) if (s.kw.some((k) => t.includes(k))) return { industry: ind.key, subindustry: sk, naics: s.naics };
  return null;
}

/** Employee-count bands used for segmentation. */
export const SIZE_BANDS = [
  { key: 'micro', label: '1–9', min: 1, max: 9 },
  { key: 'small', label: '10–49', min: 10, max: 49 },
  { key: 'medium', label: '50–249', min: 50, max: 249 },
  { key: 'large', label: '250+', min: 250, max: Infinity }
];
export const sizeBand = (n) => (n ? SIZE_BANDS.find((b) => n >= b.min && n <= b.max)?.key : null);
