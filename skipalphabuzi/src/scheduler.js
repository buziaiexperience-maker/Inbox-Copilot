// Scheduled background jobs. Schedules come from Settings › Automation.
import cron from 'node-cron';
import { config } from './config.js';
import { all, getSettings, run } from './db.js';
import { runAgent } from './agents.js';
import { checkSlas } from './sla.js';

const jobs = [];
const safe = (name, fn) => async () => {
  try { await fn(); } catch (e) { console.error(`[scheduler] ${name} failed:`, e.message); }
};

/** Retention: purge contact PII for non-customers past the retention window (suppression hashes are kept). */
export function retentionPurge() {
  const days = getSettings().retention.nonCustomerContactDays;
  const cutoff = new Date(Date.now() - days * 86400e3).toISOString();
  const r = run(`DELETE FROM contacts WHERE created_at < ? AND business_id IN (SELECT business_id FROM leads WHERE stage NOT IN ('won','engaged','meeting','proposal','negotiation') AND (last_activity_at IS NULL OR last_activity_at < ?))`, cutoff, cutoff);
  const raw = new Date(Date.now() - getSettings().retention.inboundRawDays * 86400e3).toISOString();
  run(`UPDATE inbound_submissions SET payload = '{"purged":true}' WHERE created_at < ?`, raw);
  run(`DELETE FROM pending_actions WHERE expires_at < ?`, new Date().toISOString());
  return Number(r.changes);
}

export function startScheduler() {
  if (!config.schedulerEnabled) return;
  stopScheduler();
  const a = getSettings().automation;
  const add = (expr, name, fn) => { if (cron.validate(expr)) jobs.push(cron.schedule(expr, safe(name, fn), { timezone: config.tz })); };
  add(a.discoveryCron, 'discovery', async () => {
    await runAgent('discovery', 'schedule');
    await runAgent('classification', 'schedule');
    await runAgent('qualification', 'schedule');
    await runAgent('outreach', 'schedule', { limit: Math.min(25, a.dailyDiscoveryTarget) });
  });
  add(a.sequenceCron, 'follow_up', () => runAgent('follow_up', 'schedule'));
  add('* * * * *', 'speed_to_lead', () => { if (getSettings().sla.enabled) checkSlas(); });
  add(a.stalledCron, 'daily', async () => {
    await runAgent('enrichment', 'schedule');
    await runAgent('intent', 'schedule');
    await runAgent('geo_research', 'schedule');
    await runAgent('scheduling', 'schedule');
    await runAgent('conversion', 'schedule');
    await runAgent('data_quality', 'schedule');
    retentionPurge();
  });
  console.log(`[scheduler] ${jobs.length} jobs scheduled (${config.tz})`);
}
export function stopScheduler() { while (jobs.length) jobs.pop().stop(); }
export const _territoryCount = () => all('SELECT COUNT(*) n FROM territories')[0].n;
