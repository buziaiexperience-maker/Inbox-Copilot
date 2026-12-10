// "Today": one prioritized work list for the signed-in user, gathered from every module
// (response deadlines, replies, approvals, sends, tasks, new hot leads, stalled deals, alerts).
// scope 'mine' shows items owned by the user or unowned; 'team' shows everyone's.
import { all, one, getSettings, now } from './db.js';
import { checkSlas } from './sla.js';
import { stalledLeads } from './pipeline.js';
import { setupStatus } from './golive.js';
import { config } from './config.js';

const DAY = 86400e3;
const ROLES = ['viewer', 'rep', 'manager', 'admin'];

export function today(user, { scope = 'mine' } = {}) {
  checkSlas();
  const s = getSettings();
  const isMgr = ROLES.indexOf(user.role) >= ROLES.indexOf('manager');
  const canApprove = !s.outreach.requireApproval || s.outreach.approverRoles.includes(user.role);
  const mine = scope !== 'team';
  const ownerSql = (col) => (mine ? `AND (${col} = ${Number(user.id)} OR ${col} IS NULL)` : '');
  const t = now();
  const endOfDay = new Date(new Date().setHours(23, 59, 59, 999)).toISOString();
  const groups = [];
  const add = (key, title, hint, items, tone = 'neutral') => groups.push({ key, title, hint, tone, count: items.length, items: items.slice(0, 25) });

  // Alerts that block work entirely.
  const alerts = [];
  if (s.deliverability.pausedAt) alerts.push({ tone: 'err', text: `Outreach sending is paused: ${s.deliverability.pauseReason}`, link: '#/health' });
  if (!config.demo && isMgr) { const st = setupStatus(); if (!st.ready) alerts.push({ tone: 'err', text: `Setup not finished: ${st.blockers.join(', ')}.`, link: '#/setup' }); }

  const sla = all(`SELECT r.*, b.name, l.class, l.score, l.is_demo FROM response_slas r JOIN leads l ON l.id = r.lead_id JOIN businesses b ON b.id = l.business_id
    WHERE r.status IN ('open','breached') ${ownerSql('r.owner_id')} ORDER BY r.due_at`);
  add('overdue', 'Overdue responses', 'These prospects asked for something and the response deadline has passed.',
    sla.filter((r) => r.status === 'breached').map((r) => ({ leadId: r.lead_id, name: r.name, detail: r.signal_title, due: r.due_at, cls: r.class, isDemo: r.is_demo, actions: ['respond'] })), 'err');
  add('respond', 'Respond now', 'A response clock is running — answer before it runs out.',
    sla.filter((r) => r.status === 'open').map((r) => ({ leadId: r.lead_id, name: r.name, detail: r.signal_title, due: r.due_at, cls: r.class, isDemo: r.is_demo, actions: ['respond'] })), 'warn');

  const replies = all(`SELECT o.lead_id, o.response, o.response_text, o.response_at, b.name, l.class, l.is_demo FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id
    WHERE o.response IN ('positive','neutral') AND o.response_at >= ? AND l.stage NOT IN ('won','lost','meeting','proposal','negotiation') AND l.suppressed = 0 ${ownerSql('l.owner_id')}
      AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = o.lead_id AND a.at > o.response_at AND a.type IN ('response_logged','meeting_booked','outreach_sent','outreach_approved'))
      AND NOT EXISTS (SELECT 1 FROM response_slas r WHERE r.lead_id = o.lead_id AND r.status IN ('open','breached'))
    ORDER BY o.response_at DESC`, new Date(Date.now() - 14 * DAY).toISOString());
  add('replies', 'Replies to follow up', 'They replied and nobody has followed up yet.',
    replies.map((r) => ({ leadId: r.lead_id, name: r.name, detail: `${r.response} reply: ${String(r.response_text || '').slice(0, 90)}`, at: r.response_at, cls: r.class, isDemo: r.is_demo, actions: ['respond', 'meeting'] })));

  const tasks = all(`SELECT t.*, b.name, l.is_demo FROM tasks t LEFT JOIN leads l ON l.id = t.lead_id LEFT JOIN businesses b ON b.id = l.business_id
    WHERE t.done_at IS NULL AND t.due_at <= ? ${ownerSql('t.owner_id')} ORDER BY t.due_at`, endOfDay);
  add('tasks', 'Tasks due', 'Due today or overdue.',
    tasks.map((x) => ({ taskId: x.id, leadId: x.lead_id, name: x.name || 'General', detail: x.title, due: x.due_at, overdue: x.due_at < t, isDemo: x.is_demo, actions: ['done'] })));

  const approvals = canApprove ? all(`SELECT o.id, o.lead_id, o.subject, o.step, b.name, l.class, l.is_demo FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id
    WHERE o.status = 'pending_approval' ORDER BY CASE l.class WHEN 'hot' THEN 0 WHEN 'warm' THEN 1 ELSE 2 END, o.id`) : [];
  add('approve', 'Drafts to approve', 'Personalized emails waiting for your OK.',
    approvals.map((o) => ({ outreachId: o.id, leadId: o.lead_id, name: o.name, detail: `${o.step > 1 ? `Follow-up ${o.step}: ` : ''}${o.subject}`, cls: o.class, isDemo: o.is_demo, actions: ['review'] })));

  const toSend = all(`SELECT o.id, o.lead_id, o.subject, b.name, l.is_demo FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id
    WHERE o.status = 'approved' ${ownerSql('l.owner_id')} ORDER BY o.approved_at`);
  add('send', 'Approved — send from your mailbox', 'Manual send mode: copy, send, then mark as sent.',
    toSend.map((o) => ({ outreachId: o.id, leadId: o.lead_id, name: o.name, detail: o.subject, isDemo: o.is_demo, actions: ['review'] })));

  const ready = all(`SELECT l.id, l.score, l.class, l.next_action, b.name, l.is_demo FROM leads l JOIN businesses b ON b.id = l.business_id
    WHERE l.class IN ('hot','warm') AND l.stage IN ('new','verified','enriched','qualified') AND l.suppressed = 0 AND b.status <> 'closed' ${ownerSql('l.owner_id')}
      AND NOT EXISTS (SELECT 1 FROM outreach o WHERE o.lead_id = l.id AND o.status NOT IN ('rejected','cancelled'))
    ORDER BY l.score DESC`);
  add('ready', 'Hot & warm leads to contact', 'Strong evidence of interest, not contacted yet.',
    ready.map((l) => ({ leadId: l.id, name: l.name, detail: l.next_action, score: l.score, cls: l.class, isDemo: l.is_demo, actions: ['draft'] })));

  const stalled = stalledLeads(s).filter((l) => !mine || one('SELECT 1 FROM leads WHERE id = ? AND (owner_id = ? OR owner_id IS NULL)', l.id, user.id));
  add('stalled', 'Stalled deals', 'No activity for longer than the stage limit.',
    stalled.map((l) => ({ leadId: l.id, name: l.name, detail: `${l.idleDays} days idle in ${l.stage}${l.value ? ` · $${Math.round(l.value).toLocaleString()}` : ''}`, isDemo: l.is_demo, actions: ['open'] })));

  const urgent = groups.filter((g) => ['overdue', 'respond', 'replies', 'tasks'].includes(g.key)).reduce((a, g) => a + g.count, 0);
  const total = groups.reduce((a, g) => a + g.count, 0);
  return { scope: mine ? 'mine' : 'team', alerts, groups: groups.filter((g) => g.count), urgent, total, generatedAt: t };
}

/** Small summary for the sidebar badge. */
export const urgentCount = (user) => today(user).urgent;
