// "Go live" checklist: everything a real (non-demo) deployment needs, with the current status
// and the exact fix for each item. Read-only; nothing here changes settings.
import { keyStatus } from './privacy.js';
import fs from 'node:fs';
import path from 'node:path';
import { config, aiAvailable } from './config.js';
import { one, getSettings } from './db.js';
import { FREE_MAIL } from './deliverability.js';

/** Is DATA_DIR on its own mounted (persistent) volume? */
export function storageStatus(mountsText) {
  const dir = path.resolve(config.dataDir);
  let mounts = [];
  try {
    mounts = (mountsText ?? fs.readFileSync('/proc/mounts', 'utf8')).split('\n').map((l) => l.split(' ')).filter((p) => p[1]).map(([, mp, type]) => ({ mp, type }));
  } catch { /* not Linux */ }
  const m = mounts.filter(({ mp }) => mp !== '/' && (dir === mp || dir.startsWith(`${mp}/`))).sort((a, b) => b.mp.length - a.mp.length)[0];
  if (m && !['tmpfs', 'ramfs'].includes(m.type)) return { status: 'pass', detail: `Data is on a mounted disk (${m.mp}), so it survives restarts and deploys.` };
  if (process.env.RENDER) return { status: 'fail', detail: `No disk is mounted at ${dir} — Render wipes this data on every restart and deploy.`, fix: 'In Render: switch the service to a paid instance, then Disks › Add disk with mount path /data.' };
  return { status: 'warn', detail: `Data is stored in ${dir}.`, fix: 'Make sure this folder survives restarts (on Docker or a cloud host, mount a volume there).' };
}

export function setupStatus() {
  const s = getSettings();
  const c = s.company;
  const items = [];
  const add = (key, group, label, status, detail, fix, link) => items.push({ key, group, label, status, detail, fix, link });

  // Platform
  add('demo', 'Platform', 'Demo mode off', config.demo ? 'fail' : 'pass', config.demo ? 'This workspace runs on synthetic demo data.' : 'Running on real data.',
    config.demo ? 'Use a separate service without DEMO=1 for real prospects (keep this one as your public demo).' : null);
  const st = storageStatus();
  add('storage', 'Platform', 'Permanent storage', st.status, st.detail, st.fix);
  add('session', 'Platform', 'Session secret', process.env.SESSION_SECRET ? 'pass' : 'warn', process.env.SESSION_SECRET ? 'Set.' : 'Not set — everyone is signed out on each restart.', 'Add SESSION_SECRET (Render › Environment › Generate).');
  add('datakey', 'Platform', 'Encryption key for contact data', config.dataKey ? 'pass' : 'warn', config.dataKey ? 'Set — contact emails and phones are encrypted with your key.' : 'Not set — a key file is created next to the data instead.', 'Add DATA_ENCRYPTION_KEY (Render › Environment › Generate) before adding real contacts, and keep a copy somewhere safe.');
  const ks = keyStatus();
  if (ks.changed) add('datakey_changed', 'Platform', 'Encryption key unchanged', 'fail', `DATA_ENCRYPTION_KEY is not the key this data was saved with: contact emails can't be read and ${ks.keyOnlyOptOuts} older opt-out(s) can't be matched.`, 'Set DATA_ENCRYPTION_KEY back to its previous value (from your password manager) and redeploy.');
  const pub = config.publicBaseUrl;
  add('url', 'Platform', 'Public web address', /localhost|127\.0\.0\.1/.test(pub) ? 'fail' : 'pass', pub, 'Set PUBLIC_BASE_URL to your Render address (e.g. https://your-service.onrender.com) — unsubscribe links in emails use it.');
  const admin = one(`SELECT email FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`);
  add('admin', 'Platform', 'Your admin login', admin?.email?.endsWith('.local') ? 'warn' : 'pass', `Admin: ${admin?.email || 'none'}`, 'Set ADMIN_EMAIL to your own address before first start (or add yourself as an admin in Settings › Users).', '#/settings');

  // Company & compliance
  const missing = [['name', 'company name', c.name === 'Your Company' ? '' : c.name], ['senderName', 'sender name', c.senderName === 'Your Name' ? '' : c.senderName], ['senderEmail', 'sender email', c.senderEmail], ['physicalAddress', 'physical postal address', c.physicalAddress], ['offer', 'what you sell', c.offer], ['hqZip', 'HQ ZIP', c.hqZip]].filter(([, , v]) => !v).map(([, l]) => l);
  add('company', 'Company & compliance', 'Company details', missing.length ? 'fail' : 'pass', missing.length ? `Missing: ${missing.join(', ')}.` : `${c.name} · ${c.senderEmail}`, 'Settings › Company. The postal address is legally required in every outreach email.', '#/settings');
  const dom = String(c.senderEmail || '').split('@')[1];
  add('senderdomain', 'Company & compliance', 'Sending from your own domain', !dom ? 'todo' : FREE_MAIL.has(dom) ? 'fail' : 'pass', dom ? dom : 'No sender email yet.', 'Use an address on your business domain, not Gmail/Yahoo.', '#/settings');
  const dc = s.deliverability.lastDomainCheck;
  add('domaincheck', 'Company & compliance', 'Domain email setup (SPF, DKIM, DMARC)', !dc || dc.simulated ? 'todo' : dc.overall, !dc || dc.simulated ? 'Not checked against your real domain yet.' : `Last check: ${dc.overall} (${dc.domain}).`, 'Deliverability › Re-check, then fix anything marked.', '#/health');

  // Targeting & data
  const terr = one('SELECT COUNT(*) n FROM territories').n;
  add('territory', 'Targeting & data', 'A territory to search', terr ? 'pass' : 'fail', terr ? `${terr} territory/territories saved.` : 'No territories yet.', 'Territories & ICPs › New territory (e.g. your HQ ZIP + 15 miles).', '#/targeting');
  const icps = one('SELECT COUNT(*) n FROM icps WHERE active = 1').n;
  add('icp', 'Targeting & data', 'Ideal customer profiles reviewed', icps ? 'warn' : 'fail', icps ? `${icps} active — the defaults are examples; edit them to match who you sell to.` : 'No active ICPs.', 'Territories & ICPs › Ideal Customer Profiles.', '#/targeting');
  const prov = s.automation.providers;
  add('osm', 'Targeting & data', 'OpenStreetMap discovery (free)', config.osmEnabled && prov.includes('osm') ? 'pass' : 'warn', config.osmEnabled && prov.includes('osm') ? 'On.' : 'Off.', 'Settings › Automation › enable OpenStreetMap.', '#/settings');
  add('google', 'Targeting & data', 'Google Places discovery (better coverage)', config.googlePlacesKey && prov.includes('google_places') ? 'pass' : 'warn', config.googlePlacesKey ? (prov.includes('google_places') ? 'On.' : 'Key set but disabled in Settings › Automation.') : 'Optional — not configured.', 'Add GOOGLE_PLACES_API_KEY (Google Cloud › Places API (New), with billing and a budget alert).');
  const live = one('SELECT COUNT(*) n FROM leads WHERE is_demo = 0').n;
  add('firstrun', 'Targeting & data', 'First discovery run', live ? 'pass' : 'todo', live ? `${live} real prospects found.` : 'No real prospects yet.', 'Territories & ICPs › Discover now.', '#/targeting');

  // Outreach
  add('ai', 'Outreach & AI', 'AI-written profiles and emails', aiAvailable() ? 'pass' : 'warn', aiAvailable() ? `Claude (${config.anthropicModel}).` : 'Optional — using built-in templates.', 'Add ANTHROPIC_API_KEY for personalized AI drafts, reply sorting and the full assistant.');
  const resend = s.outreach.provider === 'resend' && config.resendKey;
  add('sending', 'Outreach & AI', 'Email sending', resend ? 'pass' : 'warn', resend ? 'Resend.' : 'Manual mode — approved emails are copied and sent from your own mailbox.', 'For volume, add RESEND_API_KEY and choose Resend in Settings › Outreach controls.', '#/settings');
  add('webhook', 'Outreach & AI', 'Bounce & complaint tracking', config.resendWebhookSecret || config.ingestApiKey ? 'pass' : 'warn', config.resendWebhookSecret ? 'Resend webhook secret set.' : config.ingestApiKey ? 'Generic webhook key set.' : 'Not connected — bounces and spam complaints won\'t be detected automatically.', 'In Resend, add the webhook shown on the Deliverability page and set RESEND_WEBHOOK_SECRET.', '#/health');

  const required = ['demo', 'storage', 'url', 'company', 'territory'];
  const blockers = items.filter((i) => required.includes(i.key) && i.status === 'fail');
  return { items, ready: blockers.length === 0, blockers: blockers.map((b) => b.label), done: items.filter((i) => i.status === 'pass').length, total: items.length };
}
