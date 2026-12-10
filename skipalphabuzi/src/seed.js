// Bootstrap: admin user, default ICPs/territories, and (DEMO=1 only) a clearly labeled
// synthetic history so every screen has something to show. Demo rows carry is_demo = 1.
import { sealLegacyPayloads, upgradeSuppression, keyStatus } from './privacy.js';
import { all, getSettings, insert, one, run, saveSetting } from './db.js';
import { config } from './config.js';
import { hashPassword, verifyPassword } from './security.js';
import { discover } from './discovery.js';
import { draftOutreach, approveOutreach, markSent, recordResponse } from './outreach.js';
import { bookMeeting, runAgent } from './agents.js';
import { moveStage } from './pipeline.js';
import { rescoreAll } from './scoring.js';
import { submitInbound } from './inbound.js';
import { invalidateLearning } from './learning.js';
import { domainHealth } from './deliverability.js';

const looksLikeEmail = (e) => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(String(e || '').trim());

/**
 * Production bootstrap: the account in ADMIN_EMAIL always exists as an admin with ADMIN_PASSWORD
 * (changing ADMIN_PASSWORD in the host's settings resets it). Admin accounts whose "email" is not an
 * email address — e.g. a placeholder pasted into ADMIN_EMAIL by mistake — are removed once a real
 * admin exists. Returns a short description of what changed (never secrets).
 */
export function syncAdminFromEnv() {
  if (config.demo) return ensureAdmin() ? 'created demo admin' : null;
  const email = String(config.adminEmail || '').trim().toLowerCase();
  const pw = config.adminPassword;
  const hasUsers = one('SELECT 1 FROM users');
  if (!looksLikeEmail(email) || email.endsWith('@skipalphabuzi.local')) {
    if (!hasUsers) throw new Error('ADMIN_EMAIL must be your real email address (e.g. you@yourcompany.com).');
    return null;
  }
  if (!pw) { if (!hasUsers) throw new Error('No users yet: set ADMIN_PASSWORD (10+ characters) to create your admin account.'); return null; }
  if (pw.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
  const changes = [];
  const u = one('SELECT * FROM users WHERE email = ?', email);
  if (!u) { insert('users', { email, name: 'Admin', role: 'admin', pw_hash: hashPassword(pw) }); changes.push(`created admin ${email}`); }
  else {
    if (u.role !== 'admin') { run(`UPDATE users SET role = 'admin' WHERE id = ?`, u.id); changes.push(`made ${email} an admin`); }
    if (!verifyPassword(pw, u.pw_hash)) { run('UPDATE users SET pw_hash = ? WHERE id = ?', hashPassword(pw), u.id); changes.push(`updated the password for ${email} from ADMIN_PASSWORD`); }
  }
  const bogus = all('SELECT id, email FROM users').filter((x) => !looksLikeEmail(x.email));
  for (const b of bogus) {
    run('UPDATE leads SET owner_id = NULL WHERE owner_id = ?', b.id);
    run('UPDATE response_slas SET owner_id = NULL WHERE owner_id = ?', b.id);
    run('DELETE FROM notifications WHERE user_id = ?', b.id);
    run('UPDATE audit_log SET user_id = NULL WHERE user_id = ?', b.id);
    run('DELETE FROM users WHERE id = ?', b.id);
    changes.push('removed an account whose sign-in name was not an email address');
  }
  return changes.length ? changes.join('; ') : null;
}

export function ensureAdmin() {
  if (one('SELECT 1 FROM users')) return null;
  const password = config.adminPassword || (config.demo ? 'demo' : null);
  if (!password) throw new Error('No users yet: set ADMIN_EMAIL and ADMIN_PASSWORD (environment variables) to create the first admin account, or set DEMO=1 for the demo.');
  if (!config.demo && password.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
  insert('users', { email: config.adminEmail, name: 'Admin', role: 'admin', pw_hash: hashPassword(password) });
  if (config.demo) {
    insert('users', { email: 'manager@demo.local', name: 'Demo Manager', role: 'manager', pw_hash: hashPassword('demo') });
    insert('users', { email: 'rep@demo.local', name: 'Demo Rep', role: 'rep', pw_hash: hashPassword('demo') });
  }
  return config.adminEmail;
}

export function ensureDefaults() {
  const sealed = sealLegacyPayloads();
  if (sealed) console.log(`Privacy: encrypted ${sealed} stored form submission(s) that older versions kept as plain text.`);
  const ks = keyStatus();
  if (ks.changed) console.warn(`WARNING: DATA_ENCRYPTION_KEY differs from the key this database was created with. Stored contact emails can't be read, and ${ks.keyOnlyOptOuts} older opt-out(s) can no longer be matched. Restore the previous key.`);
  else { const up = upgradeSuppression(); if (up.upgraded) console.log(`Opt-outs: ${up.upgraded} made independent of the encryption key.`); }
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
  // Discovery → qualification happened when the lead was created; later stages happened later.
  run(`UPDATE stage_history SET ${iso('at', days + lead)} WHERE lead_id = ? AND to_stage IN ('new','verified','enriched','qualified')`, leadId);
  // Space later stages out so stage durations and sales cycles look like real deals (synthetic).
  const OFFSET = { outreach: 0, warm: 2, engaged: 3, nurture: 3, meeting: 5, proposal: 9, negotiation: 12, won: 15, lost: 15 };
  for (const [stage, off] of Object.entries(OFFSET)) run(`UPDATE stage_history SET ${iso('at', Math.max(1, days - off))} WHERE lead_id = ? AND to_stage = ?`, leadId, stage);
  run(`UPDATE leads SET closed_at = (SELECT MAX(at) FROM stage_history h WHERE h.lead_id = leads.id AND h.to_stage IN ('won','lost')) WHERE id = ? AND closed_at IS NOT NULL`, leadId);
  run(`UPDATE score_snapshots SET ${iso('created_at', days + lead)} WHERE lead_id = ? AND event = 'qualified'`, leadId);
  run(`UPDATE score_snapshots SET ${iso('created_at')} WHERE lead_id = ? AND event <> 'qualified'`, leadId);
}

/** Synthetic demo history. Deterministic so screenshots and tests are stable. */
export async function seedDemo() {
  if (!config.demo || one('SELECT 1 FROM territories')) return false;
  config.forceRules = true; // no API spend while seeding
  config.slaPaused = true; // historical demo activity gets response clocks from backfillDemoSlas()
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
        else if (fate < 4) moveStage(id, 'lost', { actor: 'demo', reasonCode: ['price', 'competitor', 'timing', 'bad_fit', 'no_decision'][k % 5] });
        else if (fate < 5) moveStage(id, 'negotiation', { actor: 'demo', lock: false });
      }
    }
    // Long-silent or undecided deals get closed out, as a sales team would (synthetic outcomes).
    if (days >= 30 && !outcome && k % 2 === 0) moveStage(id, 'lost', { actor: 'demo', reasonCode: 'no_response' });
    if (days >= 30 && outcome === 'neutral' && k % 3 !== 0) moveStage(id, 'lost', { actor: 'demo', reasonCode: k % 2 ? 'no_decision' : 'timing' });
    backdate(id, days, 4 + ((k * 17) % 25));
  }
  // Spread untouched discoveries over the last month so the trend chart reflects daily discovery.
  for (const { id } of all(`SELECT id FROM leads WHERE stage IN ('new','verified','enriched','qualified') AND NOT EXISTS (SELECT 1 FROM outreach o WHERE o.lead_id = leads.id AND o.status = 'sent') AND source = 'demo'`)) backdate(id, (id * 13) % 30);
  backfillDemoSlas();
  config.slaPaused = false;
  // Demo: an approved acknowledgement template (simulated sends only — demo records are never emailed).
  saveSetting('sla', { ...getSettings().sla, autoAck: { ...getSettings().sla.autoAck, enabled: true, approvedBy: admin.id, approvedByEmail: admin.email, approvedAt: new Date().toISOString() } });
  // Inbound demo submissions (fictional people, .example domains) — these start live response clocks.
  const inbound = [
    ['consultation', { name: 'Sam Rivera', email: 'sam@tanager-dental.example', business: 'Tanager Family Dentistry', zip: '27610', industry: 'healthcare', interest: 'AI phone answering + online booking', timeline: 'This month', consent: true }],
    ['assessment', { name: 'Pat Kim', email: 'pat@ironbark-builders.example', business: 'Ironbark Builders', zip: '27529', industry: 'construction', interest: 'Lead follow-up automation', answers: { hasWebsite: true, mobileFriendly: false, onlineBooking: false, crm: false }, consent: true }],
    ['pricing', { name: 'Lee Brooks', email: 'lee@verdant-yoga.example', business: 'Verdant Yoga Studio', zip: '27604', industry: 'beauty', interest: 'Website + booking', options: { website: true, booking: true }, consent: true }],
    ['booking', { name: 'Ari Chen', email: 'ari@saltmarsh-law.example', business: 'Saltmarsh Law Group', zip: '27601', industry: 'legal', interest: 'Client intake automation', meetingAt: new Date(Date.now() + 2 * DAY).toISOString().slice(0, 16), consent: true }]
  ];
  for (const [form, body] of inbound) {
    const r = await submitInbound(form, body, { referrer: 'demo', isDemo: true });
    if (r.submissionId) {
      const lid = one('SELECT lead_id FROM inbound_submissions WHERE id = ?', r.submissionId).lead_id;
      if (lid) {
        run('UPDATE leads SET is_demo = 1 WHERE id = ?', lid);
        run('UPDATE businesses SET is_demo = 1 WHERE id = (SELECT business_id FROM leads WHERE id = ?)', lid);
        run('UPDATE contacts SET is_demo = 1, basis = \'demo\' WHERE business_id = (SELECT business_id FROM leads WHERE id = ?)', lid);
        run('UPDATE signals SET is_demo = 1 WHERE business_id = (SELECT business_id FROM leads WHERE id = ?)', lid);
        run('UPDATE activities SET is_demo = 1 WHERE lead_id = ?', lid);
        run('UPDATE response_slas SET is_demo = 1 WHERE lead_id = ?', lid);
      }
    }
  }
  for (let d = 0; d < 9; d++) {
    insert('costs', { category: 'data_provider', source: 'demo', amount: 18.5, note: 'Data enrichment credits (demo)', is_demo: 1, at: new Date(Date.now() - d * 7 * DAY).toISOString() });
    insert('costs', { category: 'email_platform', amount: 20, note: 'Email sending plan (demo)', is_demo: 1, at: new Date(Date.now() - d * 7 * DAY).toISOString() });
    insert('costs', { category: 'ai', amount: 6.2, note: 'AI model usage (demo)', is_demo: 1, at: new Date(Date.now() - d * 7 * DAY).toISOString() });
  }
  simulateDemoDelivery();
  // Synthetic history: meeting-prep tasks for meetings long past count as done.
  run(`UPDATE tasks SET done_at = due_at WHERE done_at IS NULL AND due_at < ? AND lead_id IN (SELECT id FROM leads WHERE is_demo = 1)`, new Date(Date.now() - 2 * DAY).toISOString());
  run('DELETE FROM notifications');
  invalidateLearning();
  rescoreAll();
  for (const a of ['geo_research', 'classification', 'intent', 'qualification', 'scheduling', 'conversion', 'follow_up', 'data_quality']) await runAgent(a, 'seed');
  await domainHealth();
  run('UPDATE agent_runs SET is_demo = 1');
  run('UPDATE notifications SET read = 1');
  insert('notifications', { type: 'info', title: 'Demo workspace ready', body: 'All businesses, signals and results here are synthetic demo data.' });
  config.forceRules = false; config.websiteAudit = audit;
  return true;
}

/**
 * Response-time history for the synthetic demo leads. Response delays are generated from each
 * lead's id (deterministic, independent of outcomes) so the speed-to-lead reports have data to
 * show without implying a result the demo didn't produce.
 */
function backfillDemoSlas() {
  const s = getSettings().sla;
  const team = all(`SELECT id FROM users WHERE role IN ('rep','manager') ORDER BY id`);
  const sigs = all(`SELECT sg.type, sg.title, sg.observed_at, sg.id AS signal_id, l.id AS lead_id, l.owner_id FROM signals sg JOIN leads l ON l.business_id = sg.business_id
    WHERE l.is_demo = 1 AND sg.category IN ('verified_intent','engagement') ORDER BY sg.observed_at`);
  const seen = new Set();
  let i = 0;
  for (const g of sigs) {
    const target = s.targets[g.type];
    if (target == null || seen.has(g.lead_id)) continue;
    seen.add(g.lead_id);
    const start = new Date(g.observed_at).getTime();
    const due = start + target * 60e3;
    const h = ((g.lead_id * 2654435761) % 1000) / 1000;
    const mins = h < 0.16 ? 1 + (h / 0.16) * 4 : h < 0.38 ? 5 + ((h - 0.16) / 0.22) * 55 : h < 0.68 ? 60 + ((h - 0.38) / 0.3) * 420 : h < 0.88 ? 480 + ((h - 0.68) / 0.2) * 2400 : null;
    const at = mins == null ? null : start + mins * 60e3;
    const responded = at != null && at < Date.now();
    const owner = g.owner_id || team[i++ % Math.max(1, team.length)]?.id || null;
    if (owner && !g.owner_id) run('UPDATE leads SET owner_id = ? WHERE id = ?', owner, g.lead_id);
    const status = responded ? (at <= due ? 'met' : 'missed') : due > Date.now() ? 'open' : Date.now() - start > 7 * DAY ? 'expired' : 'breached';
    insert('response_slas', { lead_id: g.lead_id, signal_id: g.signal_id, signal_type: g.type, signal_title: g.title, owner_id: owner, target_minutes: target,
      started_at: new Date(start).toISOString(), due_at: new Date(due).toISOString(), status, is_demo: 1,
      first_response_at: responded ? new Date(at).toISOString() : null, response_ms: responded ? Math.round(at - start) : null,
      response_channel: responded ? ['call', 'email', 'email', 'meeting'][g.lead_id % 4] : null, responder: responded ? 'demo' : null,
      breached_at: !responded && due < Date.now() ? new Date(due).toISOString() : null });
    if (responded) insert('activities', { lead_id: g.lead_id, type: 'response_logged', detail: 'Responded (synthetic demo history)', actor: 'demo', is_demo: 1, at: new Date(at).toISOString() });
  }
}

/**
 * Synthetic delivery outcomes for simulated demo sends: delivered, plus one hard bounce, one soft
 * bounce, and two businesses whose websites failed twice ("may have closed"). Demo outcomes never
 * affect the real sending pause, which only looks at non-demo sends.
 */
function simulateDemoDelivery() {
  const sent = all(`SELECT id, contact_id, lead_id, sent_at FROM outreach WHERE is_demo = 1 AND status = 'sent' ORDER BY step DESC, id`);
  sent.forEach((o, i) => {
    const at = new Date(new Date(o.sent_at).getTime() + 90e3).toISOString();
    if (i === 7) {
      run(`UPDATE outreach SET delivery_status = 'bounced', bounce_type = 'hard', bounced_at = ? WHERE id = ?`, at, o.id);
      if (o.contact_id) run(`UPDATE contacts SET verify_status = 'invalid', verify_reason = 'Hard bounce', verified_at = ? WHERE id = ?`, at, o.contact_id);
      insert('activities', { lead_id: o.lead_id, type: 'email_bounced', detail: 'Hard bounce — address marked invalid and suppressed (synthetic)', actor: 'provider', is_demo: 1, at });
    } else if (i === 19) {
      run(`UPDATE outreach SET delivery_status = 'bounced', bounce_type = 'soft', bounced_at = ? WHERE id = ?`, at, o.id);
      if (o.contact_id) run('UPDATE contacts SET soft_bounces = 1 WHERE id = ?', o.contact_id);
    } else run(`UPDATE outreach SET delivery_status = 'delivered', delivered_at = ? WHERE id = ?`, at, o.id);
  });
  for (const b of all(`SELECT id, tech FROM businesses WHERE is_demo = 1 AND website IS NOT NULL ORDER BY id LIMIT 2 OFFSET 40`)) {
    const tech = { ...(JSON.parse(b.tech || '{}')), checked: true, reachable: false, unreachableStreak: 2, error: 'Site did not respond (synthetic)' };
    run('UPDATE businesses SET tech = ? WHERE id = ?', JSON.stringify(tech), b.id);
  }
}
