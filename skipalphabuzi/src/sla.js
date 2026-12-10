// Speed-to-lead: response deadlines (SLAs) for high-intent moments.
// A clock starts when a prospect shows verified intent or engages (booking, consultation
// request, form, positive reply). The lead is auto-assigned, the owner is notified, and a
// human response (email sent, call/meeting logged) stops the clock. Missed deadlines are
// escalated. Automatic acknowledgements never count as a response.
import { all, one, insert, run, update, getSettings, now } from './db.js';
import { config } from './config.js';

export const CHANNELS = { call: 'Phone call', email: 'Email', sms: 'Text message', meeting: 'Meeting', in_person: 'In person', other: 'Other' };
export const OPEN = ['open', 'breached'];
const EXPIRE_AFTER_MS = 7 * 86400e3; // unanswered clocks close as "no response" after a week

// ---------- business hours ----------
const fmtCache = new Map();
function localParts(date, tz) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' }); fmtCache.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
export function isBusinessTime(date, bh, tz = config.tz) {
  const { dow, minutes } = localParts(date, tz);
  return bh.days.includes(dow) && minutes >= bh.start * 60 && minutes < bh.end * 60;
}
/** Deadline = start + N minutes, counting only business minutes when business hours are on. */
export function addBusinessMinutes(start, mins, bh, tz = config.tz) {
  if (!bh?.enabled) return new Date(start.getTime() + mins * 60e3);
  let t = Math.floor(start.getTime() / 60e3) * 60e3, left = mins, guard = 0;
  while (left > 0 && guard++ < 30000) { if (isBusinessTime(new Date(t), bh, tz)) left--; t += 60e3; }
  // If the clock lands outside hours, nothing is due until hours resume.
  while (!isBusinessTime(new Date(t - 60e3), bh, tz) && guard++ < 30000) t += 60e3;
  return new Date(t);
}

// ---------- assignment ----------
export function assignOwner(leadId, s = getSettings().sla, actor = 'system') {
  let users = all(`SELECT id, email, name FROM users WHERE disabled_at IS NULL AND role IN (${s.assignRoles.map(() => '?').join(',') || "''"})`, ...s.assignRoles);
  if (!users.length) users = all(`SELECT id, email, name FROM users WHERE disabled_at IS NULL AND role IN ('manager','admin')`);
  if (!users.length) return null;
  const load = (uid) => one(`SELECT COUNT(*) n FROM response_slas WHERE owner_id = ? AND status IN ('open','breached')`, uid).n;
  const pick = users.map((u) => ({ ...u, n: load(u.id) })).sort((a, b) => a.n - b.n || a.id - b.id)[0];
  run('UPDATE leads SET owner_id = ? WHERE id = ?', pick.id, leadId);
  insert('activities', { lead_id: leadId, type: 'assigned', detail: `Assigned to ${pick.name || pick.email} (fewest open response deadlines)`, actor, at: now() });
  return pick.id;
}

/** Start (or tighten) a response clock for a fresh signal. Called from recordSignal. */
export function startSla(businessId, signal, signalId) {
  const s = getSettings().sla;
  if (!s.enabled || config.slaPaused) return null;
  const target = s.targets[signal.type];
  if (target == null) return null;
  const observed = new Date(signal.observedAt || Date.now());
  if (Date.now() - observed.getTime() > 24 * 3600e3) return null; // historical signals don't start a clock
  const lead = one('SELECT * FROM leads WHERE business_id = ?', businessId);
  if (!lead || lead.suppressed || ['won', 'lost'].includes(lead.stage)) return null;
  const due = addBusinessMinutes(observed, Number(target), s.businessHours).toISOString();
  const open = one(`SELECT * FROM response_slas WHERE lead_id = ? AND status IN ('open','breached')`, lead.id);
  if (open) {
    // One clock per lead: a newer, stricter signal can only pull the deadline earlier.
    if (open.status === 'open' && due < open.due_at) update('response_slas', open.id, { due_at: due, signal_type: signal.type, signal_id: signalId, target_minutes: Number(target) });
    return open.id;
  }
  const owner = lead.owner_id || assignOwner(lead.id, s);
  const id = insert('response_slas', {
    lead_id: lead.id, signal_id: signalId, signal_type: signal.type, signal_title: signal.title || signal.type,
    owner_id: owner, target_minutes: Number(target), started_at: observed.toISOString(), due_at: due, status: 'open', is_demo: signal.isDemo ? 1 : 0
  });
  const b = one('SELECT name FROM businesses WHERE id = ?', businessId);
  insert('activities', { lead_id: lead.id, type: 'sla_started', detail: `Respond by ${due.slice(11, 16)} UTC (${target} min target) — ${signal.title || signal.type}`, actor: 'system', is_demo: lead.is_demo, at: now() });
  insert('notifications', { type: 'sla_started', title: `New ${signal.title || signal.type}: ${b.name} — respond within ${fmtMinutes(target)}`, lead_id: lead.id, user_id: owner });
  return id;
}

/** A human responded (email sent, call/meeting logged). Closes open clocks as met or missed. */
export function markResponded(leadId, { channel = 'other', actor = 'user', at = now() } = {}) {
  const open = all(`SELECT * FROM response_slas WHERE lead_id = ? AND status IN ('open','breached')`, leadId);
  for (const r of open) {
    const ms = Math.max(0, new Date(at) - new Date(r.started_at));
    update('response_slas', r.id, { first_response_at: at, response_ms: ms, response_channel: channel, responder: actor, status: at <= r.due_at ? 'met' : 'missed' });
  }
  return open.length;
}

export function cancelSlas(leadId, reason) {
  return Number(run(`UPDATE response_slas SET status = 'cancelled', cancel_reason = ? WHERE lead_id = ? AND status IN ('open','breached')`, reason, leadId).changes);
}

/** Breach detection + escalation. Runs every minute from the scheduler and on reads. */
export function checkSlas() {
  const t = now();
  const breached = all(`SELECT r.*, b.name, l.is_demo AS demo FROM response_slas r JOIN leads l ON l.id = r.lead_id JOIN businesses b ON b.id = l.business_id WHERE r.status = 'open' AND r.due_at < ?`, t);
  const managers = all(`SELECT id FROM users WHERE role IN ('manager','admin')`);
  for (const r of breached) {
    update('response_slas', r.id, { status: 'breached', breached_at: t, escalated_at: t });
    insert('activities', { lead_id: r.lead_id, type: 'sla_breached', detail: `Response deadline missed (${fmtMinutes(r.target_minutes)} target) — escalated`, actor: 'system', is_demo: r.demo, at: t });
    insert('tasks', { lead_id: r.lead_id, owner_id: r.owner_id, title: `URGENT: respond to ${r.name} (deadline missed)`, due_at: t });
    const title = `Missed response deadline: ${r.name}${r.demo ? ' (demo)' : ''}`;
    insert('notifications', { type: 'sla_breached', title, body: r.signal_title, lead_id: r.lead_id, user_id: r.owner_id });
    for (const m of managers.filter((m) => m.id !== r.owner_id)) insert('notifications', { type: 'sla_escalation', title: `Escalation — ${title}`, body: r.signal_title, lead_id: r.lead_id, user_id: m.id });
  }
  const expired = run(`UPDATE response_slas SET status = 'expired' WHERE status = 'breached' AND started_at < ?`, new Date(Date.now() - EXPIRE_AFTER_MS).toISOString());
  return { breached: breached.length, expired: Number(expired.changes) };
}

export function fmtMinutes(m) {
  m = Number(m);
  return m < 60 ? `${m} min` : m < 1440 ? `${+(m / 60).toFixed(1)} h` : `${+(m / 1440).toFixed(1)} days`;
}

// ---------- reporting ----------
export const BUCKETS = [
  { key: 'b5', label: '≤ 5 min', max: 5 }, { key: 'b15', label: '5–15 min', max: 15 }, { key: 'b60', label: '15–60 min', max: 60 },
  { key: 'b240', label: '1–4 hours', max: 240 }, { key: 'b1440', label: '4–24 hours', max: 1440 }, { key: 'bmore', label: 'Over 24 hours', max: Infinity },
  { key: 'none', label: 'No response', max: null }
];
const quantile = (xs, q) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(q * xs.length))] : null);

export function slaQueue({ demo } = {}) {
  checkSlas();
  const d = demo === 'exclude' ? 'AND r.is_demo = 0' : demo === 'only' ? 'AND r.is_demo = 1' : '';
  const base = `SELECT r.*, b.name, l.score, l.class, l.stage, u.name AS owner_name, u.email AS owner_email FROM response_slas r
    JOIN leads l ON l.id = r.lead_id JOIN businesses b ON b.id = l.business_id LEFT JOIN users u ON u.id = r.owner_id`;
  return {
    open: all(`${base} WHERE r.status IN ('open','breached') ${d} ORDER BY r.due_at`),
    recent: all(`${base} WHERE r.status IN ('met','missed') ${d} ORDER BY r.first_response_at DESC LIMIT 25`)
  };
}

export function slaStats({ demo, from } = {}) {
  const w = ["r.status <> 'cancelled'"], p = [];
  if (demo === 'exclude') w.push('r.is_demo = 0');
  if (demo === 'only') w.push('r.is_demo = 1');
  if (from) { w.push('r.started_at >= ?'); p.push(from); }
  const rows = all(`SELECT r.*, l.stage, u.name AS owner_name, u.email AS owner_email,
      (CASE WHEN l.stage IN ('meeting','proposal','negotiation','won') OR EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = l.id AND a.type = 'meeting_booked') THEN 1 ELSE 0 END) AS got_meeting
    FROM response_slas r JOIN leads l ON l.id = r.lead_id LEFT JOIN users u ON u.id = r.owner_id WHERE ${w.join(' AND ')}`, ...p);
  const mins = rows.filter((r) => r.response_ms != null).map((r) => r.response_ms / 60000).sort((a, b) => a - b);
  const judged = rows.filter((r) => ['met', 'missed', 'breached', 'expired'].includes(r.status));
  const met = judged.filter((r) => r.status === 'met').length;
  const bucketOf = (r) => (r.response_ms == null ? (['breached', 'expired'].includes(r.status) ? 'none' : null) : BUCKETS.find((b) => b.max != null && r.response_ms / 60000 <= b.max).key);
  const buckets = BUCKETS.map((b) => {
    const xs = rows.filter((r) => bucketOf(r) === b.key);
    const closed = xs.filter((r) => ['won', 'lost'].includes(r.stage));
    return { ...b, max: undefined, n: xs.length, meetings: xs.filter((r) => r.got_meeting).length, meetingRate: xs.length ? Math.round((xs.filter((r) => r.got_meeting).length / xs.length) * 1000) / 10 : null,
      won: xs.filter((r) => r.stage === 'won').length, winRate: closed.length ? Math.round((xs.filter((r) => r.stage === 'won').length / closed.length) * 1000) / 10 : null };
  });
  const owners = new Map();
  for (const r of rows) {
    const k = r.owner_id ?? 0;
    const o = owners.get(k) || { ownerId: r.owner_id, owner: r.owner_name || r.owner_email || 'Unassigned', open: 0, met: 0, late: 0, times: [] };
    if (OPEN.includes(r.status)) o.open++;
    if (r.status === 'met') o.met++;
    if (['missed', 'breached', 'expired'].includes(r.status)) o.late++;
    if (r.response_ms != null) o.times.push(r.response_ms / 60000);
    owners.set(k, o);
  }
  return {
    total: rows.length, openNow: rows.filter((r) => r.status === 'open').length, overdueNow: rows.filter((r) => r.status === 'breached').length,
    medianMinutes: quantile(mins, 0.5) == null ? null : Math.round(quantile(mins, 0.5) * 10) / 10,
    p90Minutes: quantile(mins, 0.9) == null ? null : Math.round(quantile(mins, 0.9) * 10) / 10,
    metRate: judged.length ? Math.round((met / judged.length) * 1000) / 10 : null, judged: judged.length,
    buckets, byOwner: [...owners.values()].map(({ times, ...o }) => ({ ...o, medianMinutes: times.length ? Math.round(quantile(times.sort((a, b) => a - b), 0.5) * 10) / 10 : null, metRate: o.met + o.late ? Math.round((o.met / (o.met + o.late)) * 1000) / 10 : null })),
    includesDemo: rows.some((r) => r.is_demo)
  };
}
