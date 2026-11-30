// Bootstrap: admin user, default ICPs/territories, and (DEMO=1 only) a clearly labeled
// synthetic history so every screen has something to show. Demo rows carry is_demo = 1.
import { all, getSettings, insert, one, run, saveSetting } from './db.js';
import { config } from './config.js';
import { hashPassword } from './security.js';
import { discover } from './discovery.js';
import { draftOutreach, approveOutreach, markSent, recordResponse } from './outreach.js';
import { bookMeeting, runAgent } from './agents.js';
import { moveStage } from './pipeline.js';
import { rescoreAll } from './scoring.js';
import { submitInbound } from './inbound.js';
import { invalidateLearning } from './learning.js';

export function ensureAdmin() {
  if (one('SELECT 1 FROM users')) return null;
  const password = config.adminPassword || (config.demo ? 'demo' : null);
  if (!password) throw new Error('Set ADMIN_PASSWORD in .env to create the first admin account.');
  insert('users', { email: config.adminEmail, name: 'Admin', role: 'admin', pw_hash: hashPassword(password) });
  if (config.demo) {
    insert('users', { email: 'manager@demo.local', name: 'Demo Manager', role: 'manager', pw_hash: hashPassword('demo') });
    insert('users', { email: 'rep@demo.local', name: 'Demo Rep', role: 'rep', pw_hash: hashPassword('demo') });
  }
  return config.adminEmail;
}

export function ensureDefaults() {
  if (!one('SELECT 1 FROM icps')) {
    insert('icps', { name: 'Local service SMBs needing AI automation', product: 'AI automation & online booking', description: 'Owner-led service businesses with front-office load',
      industries: ['healthcare', 'construction', 'beauty', 'automotive', 'legal', 'real_estate'], min_employees: 3, max_employees: 150, needs: ['no_online_booking', 'website_not_mobile', 'website_outdated', 'hiring', 'operational_challenge'], max_distance_mi: 50, deal_value: 6500 });
    insert('icps', { name: 'Websites for new & growing businesses', product: 'Website build / modernization', description: 'New registrations and businesses with weak sites',
      industries: ['hospitality', 'retail', 'financial', 'education', 'nonprofit', 'smb_other'], min_employees: 1, max_employees: 60, max_years: 40, needs: ['website_missing', 'website_outdated', 'website_no_https', 'new_registration'], max_distance_mi: 25, deal_value: 4200 });
  }
}

const DAY = 86400e3;
function backdate(leadId, days, lead = 0) {
  const iso = (col, d = days) => `${col} = CASE WHEN ${col} IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', ${col}, '-${d} days') END`;
  run(`UPDATE leads SET ${iso('created_at', days + lead)}, ${iso('stage_changed_at')}, ${iso('closed_at')}, ${iso('last_activity_at')} WHERE id = ?`, leadId);
  run(`UPDATE activities SET ${iso('at')} WHERE lead_id = ?`, leadId);
  run(`UPDATE outreach SET ${iso('created_at')}, ${iso('sent_at')}, ${iso('approved_at')}, ${iso('response_at')} WHERE lead_id = ?`, leadId);
  run(`UPDATE signals SET ${iso('observed_at')} WHERE business_id = (SELECT business_id FROM leads WHERE id = ?) AND category IN ('engagement','verified_intent') AND source = 'Demo data generator'`, leadId);
}

/** Synthetic demo history. Deterministic so screenshots and tests are stable. */
export async function seedDemo() {
  if (!config.demo || one('SELECT 1 FROM territories')) return false;
  config.forceRules = true; // no API spend while seeding
  const audit = config.websiteAudit; config.websiteAudit = false; // demo domains are fictional
  saveSetting('company', { ...getSettings().company, name: 'BuziAI Studio (demo)', senderName: 'Demo Sender', senderEmail: 'hello@demo.example', physicalAddress: '100 Demo Plaza, Suite 1, Raleigh, NC 27601 (demo)', website: 'https://demo.example', hqZip: '27610', bookingUrl: 'https://demo.example/book', competitorSubindustries: ['it_services', 'software'] });
  saveSetting('automation', { ...getSettings().automation, providers: ['demo'] });
  const t1 = insert('territories', { name: 'SE Raleigh 15-mile radius', type: 'radius', zips: ['27610'], center_lat: 35.7448, center_lng: -78.5655, radius_mi: 15, auto_discover: 1, daily_target: 25 });
  insert('territories', { name: 'Cary–Apex–Morrisville ZIPs', type: 'zip_list', zips: ['27511', '27513', '27519', '27502', '27560'], auto_discover: 1, daily_target: 15 });
  insert('territories', { name: 'Downtown Raleigh district', type: 'polygon', polygon: [[-78.66, 35.765], [-78.62, 35.765], [-78.62, 35.79], [-78.66, 35.79]], auto_discover: 0, daily_target: 10 });
  for (const t of all('SELECT * FROM territories')) await discover({ territory: t, target: t.id === t1 ? 120 : 60 });

  const camp = insert('campaigns', { name: 'Q4 local automation (A/B)', offer: 'AI automation & online booking', is_demo: 1,
    steps: [{ day: 0 }, { day: 4 }, { day: 11 }], variants: [{ key: 'A', cta: 'Would a 15-minute call next week be useful?' }, { key: 'B', cta: 'Want a free 5-point website & booking audit? Just reply "audit".', angle: 'No pitch — just a short list of fixes.' }] });
  const admin = one(`SELECT * FROM users WHERE role = 'admin'`);
  const qualified = all(`SELECT id FROM leads WHERE stage = 'qualified' ORDER BY id`);
  let k = 0;
  const replies = {
    positive: ['Thanks for reaching out — yes, we\'ve been meaning to fix our booking. Could we talk Thursday afternoon?', 'Interested. What would pricing look like for two locations?', 'Sounds good, send me some times next week.'],
    neutral: ['Who else do you work with around here?', 'Forwarding to our office manager.'],
    negative: ['Not interested, thanks.', 'We already have someone for this.'],
    unsubscribe: ['Please remove me from your list.']
  };
  for (const { id } of qualified.slice(0, 90)) {
    await new Promise((r) => setImmediate(r));
    k++;
    const o = await draftOutreach(id, { campaignId: camp });
    if (o.status !== 'pending_approval') continue;
    if (k % 7 === 0) continue; // leave some in the approval queue
    await approveOutreach(o.id, admin);
    markSent(o.id, { actor: 'demo' });
    const days = 5 + ((k * 37) % 70);
    const roll = (k * 53) % 100;
    let outcome = null;
    if (roll < 22) outcome = 'positive'; else if (roll < 32) outcome = 'neutral'; else if (roll < 42) outcome = 'negative'; else if (roll < 45) outcome = 'unsubscribe';
    if (outcome) await recordResponse(o.id, replies[outcome][k % replies[outcome].length], { actor: 'demo' });
    if (outcome === 'positive') {
      if (k % 4 !== 3) bookMeeting(id, { at: new Date(Date.now() - (days - 4) * DAY).toISOString(), actor: 'demo', source: 'Demo data generator' });
      const fate = (k * 29) % 10;
      if (fate < 6 && k % 4 !== 3) {
        moveStage(id, 'proposal', { actor: 'demo', lock: false });
        if (fate < 3) moveStage(id, 'won', { actor: 'demo', value: 3500 + ((k * 911) % 9000) });
        else if (fate < 4) moveStage(id, 'lost', { actor: 'demo', reason: 'Chose a cheaper option' });
        else if (fate < 5) moveStage(id, 'negotiation', { actor: 'demo', lock: false });
      }
    }
    backdate(id, days, 4 + ((k * 17) % 25));
  }
  // Spread untouched discoveries over the last month so the trend chart reflects daily discovery.
  for (const { id } of all(`SELECT id FROM leads WHERE stage IN ('new','verified','enriched','qualified') AND NOT EXISTS (SELECT 1 FROM outreach o WHERE o.lead_id = leads.id AND o.status = 'sent') AND source = 'demo'`)) backdate(id, (id * 13) % 30);
  // Inbound demo submissions (fictional people, .example domains), flagged demo afterwards.
  const inbound = [
    ['consultation', { name: 'Sam Rivera', email: 'sam@tanager-dental.example', business: 'Tanager Family Dentistry', zip: '27610', industry: 'healthcare', interest: 'AI phone answering + online booking', timeline: 'This month', consent: true }],
    ['assessment', { name: 'Pat Kim', email: 'pat@ironbark-builders.example', business: 'Ironbark Builders', zip: '27529', industry: 'construction', interest: 'Lead follow-up automation', answers: { hasWebsite: true, mobileFriendly: false, onlineBooking: false, crm: false }, consent: true }],
    ['pricing', { name: 'Lee Brooks', email: 'lee@verdant-yoga.example', business: 'Verdant Yoga Studio', zip: '27604', industry: 'beauty', interest: 'Website + booking', options: { website: true, booking: true }, consent: true }],
    ['booking', { name: 'Ari Chen', email: 'ari@saltmarsh-law.example', business: 'Saltmarsh Law Group', zip: '27601', industry: 'legal', interest: 'Client intake automation', meetingAt: new Date(Date.now() + 2 * DAY).toISOString().slice(0, 16), consent: true }]
  ];
  for (const [form, body] of inbound) {
    const r = await submitInbound(form, body, { referrer: 'demo' });
    if (r.submissionId) {
      const lid = one('SELECT lead_id FROM inbound_submissions WHERE id = ?', r.submissionId).lead_id;
      if (lid) {
        run('UPDATE leads SET is_demo = 1 WHERE id = ?', lid);
        run('UPDATE businesses SET is_demo = 1 WHERE id = (SELECT business_id FROM leads WHERE id = ?)', lid);
        run('UPDATE contacts SET is_demo = 1, basis = \'demo\' WHERE business_id = (SELECT business_id FROM leads WHERE id = ?)', lid);
        run('UPDATE signals SET is_demo = 1 WHERE business_id = (SELECT business_id FROM leads WHERE id = ?)', lid);
        run('UPDATE activities SET is_demo = 1 WHERE lead_id = ?', lid);
      }
    }
  }
  for (let d = 0; d < 9; d++) {
    insert('costs', { category: 'data_provider', amount: 18.5, note: 'Data enrichment credits (demo)', is_demo: 1, at: new Date(Date.now() - d * 7 * DAY).toISOString() });
    insert('costs', { category: 'email_platform', amount: 20, note: 'Email sending plan (demo)', is_demo: 1, at: new Date(Date.now() - d * 7 * DAY).toISOString() });
    insert('costs', { category: 'ai', amount: 6.2, note: 'AI model usage (demo)', is_demo: 1, at: new Date(Date.now() - d * 7 * DAY).toISOString() });
  }
  run('DELETE FROM notifications');
  invalidateLearning();
  rescoreAll();
  for (const a of ['geo_research', 'classification', 'intent', 'qualification', 'scheduling', 'conversion', 'follow_up']) await runAgent(a, 'seed');
  run('UPDATE agent_runs SET is_demo = 1');
  run('UPDATE notifications SET read = 1');
  insert('notifications', { type: 'info', title: 'Demo workspace ready', body: 'All businesses, signals and results here are synthetic demo data.' });
  config.forceRules = false; config.websiteAudit = audit;
  return true;
}
