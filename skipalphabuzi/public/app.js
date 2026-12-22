// SkipAlphaBuzi single-page app. No build step: plain ES modules + template strings.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const money = (n) => (n == null ? '—' : `$${Math.round(n).toLocaleString()}`);
const pct = (n) => (n == null ? '—' : `${n}%`);
const ago = (iso) => { if (!iso) return '—'; const d = (Date.now() - new Date(iso)) / 1000; if (d < 0) return `in ${Math.round(-d / 86400)}d`; return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m ago` : d < 86400 ? `${Math.round(d / 3600)}h ago` : `${Math.round(d / 86400)}d ago`; };
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

const ICON = {
  dash: '<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7M17 11a4 4 0 1 0 0-8M22 21c0-3-2-6-5-7"/>',
  kanban: '<rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="12" rx="1"/><rect x="17" y="3" width="4" height="8" rx="1"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 14h.01M15 14h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 13l2 2M14 4c3 0 6 3 6 6 0 3-4 7-8 9l-7-7c2-4 6-8 9-8z"/><circle cx="15" cy="9" r="1.5"/>',
  dollar: '<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>'
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

const state = { me: null, meta: null, route: 'dashboard', filters: { demo: '' }, assistant: [], notifs: [] };

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: 'same-origin', ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
  if (r.status === 401 && !path.includes('/auth/')) { state.me = null; renderLogin(); throw new Error('Signed out'); }
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}
const post = (p, body = {}) => api(p, { method: 'POST', body });
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms); }
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { if (e.message !== 'Signed out') toast(e.message, 4200); } };
const can = (role) => ['viewer', 'rep', 'manager', 'admin'].indexOf(state.me?.role) >= ['viewer', 'rep', 'manager', 'admin'].indexOf(role);

// ---------- tooltip ----------
const tip = $('#tip');
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest('[data-tip]');
  if (!t) { tip.style.opacity = 0; return; }
  tip.innerHTML = t.dataset.tip; tip.style.opacity = 1;
  const x = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 12);
  tip.style.left = `${x}px`; tip.style.top = `${e.clientY + 14}px`;
});

// ---------- small components ----------
const clsBadge = (c) => `<span class="badge cls-${c}">${({ hot: 'Hot', warm: 'Warm', cold: 'Cold', low: 'Low priority' })[c] || c}</span>`;
const demoBadge = (d) => (d ? '<span class="badge demo" title="Synthetic demonstration data — not a real business">DEMO</span>' : '');
const scoreRing = (s, c) => `<span class="score" style="--v:${s};--c:var(--${c})" aria-label="Score ${s}"><span>${s}</span></span>`;
const basisBadge = (b) => `<span class="badge basis-${b}">${({ verified: 'Verified', estimate: 'Estimate', inference: 'AI inference', unknown: 'Unknown' })[b] || b}</span>`;
const catBadge = (c) => `<span class="badge cat-${c}">${state.meta.signalCategories[c] || c}</span>`;
// ---------- speed-to-lead helpers ----------
const fmtMin = (m) => (m == null ? '—' : m < 1 ? '< 1 min' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${+(m / 60).toFixed(1)} h` : `${+(m / 1440).toFixed(1)} days`);
function fmtLeft(ms) {
  const a = Math.abs(ms), m = Math.floor(a / 60000), sec = Math.floor(a / 1000) % 60;
  const t = m < 60 ? `${m}:${String(sec).padStart(2, '0')}` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
  return ms >= 0 ? `${t} left` : `Overdue ${t}`;
}
const clock = (due) => `<span class="clock" data-due="${esc(due)}" role="timer"></span>`;
function tickClocks() {
  $$('[data-due]').forEach((el) => {
    const ms = new Date(el.dataset.due) - Date.now();
    el.textContent = `⏱ ${fmtLeft(ms)}`;
    el.classList.toggle('late', ms < 0); el.classList.toggle('soon', ms >= 0 && ms < 5 * 60e3);
  });
}
setInterval(tickClocks, 1000);
const CHANNEL_LABELS = { call: 'call', email: 'email', meeting: 'meeting', sms: 'text' };
const respondButtons = (leadId) => `<div class="row" style="margin-top:8px">${Object.entries(CHANNEL_LABELS).map(([k, l]) => `<button class="btn sm" data-respond="${leadId}" data-ch="${k}">Log ${l}</button>`).join('')}</div>`;
function bindRespond(root, after) {
  $$('[data-respond]', root).forEach((b) => (b.onclick = guard(async (e) => {
    e.stopPropagation();
    const v = await formDialog({ title: `Log ${CHANNEL_LABELS[b.dataset.ch]}`, fields: [{ name: 'note', label: 'What happened? (optional)', type: 'textarea', rows: 3, placeholder: 'e.g. Left a voicemail; they asked for pricing' }], ok: 'Log response' });
    const note = v === null ? null : v.note;
    if (note === null) return;
    const r = await post(`/api/leads/${b.dataset.respond}/respond`, { channel: b.dataset.ch, note });
    const sl = r.sla;
    toast(sl && sl.first_response_at ? `Response logged — ${fmtMin(sl.response_ms / 60000)} after the request (${sl.status === 'met' ? 'within' : 'outside'} target)` : 'Response logged');
    after();
  })));
}
const kpiCard = (label, value, note = '', cls = '') => `<div class="card kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="note">${note}</div></div>`;
const stageLabel = (k) => state.meta.stages.find((s) => s.key === k)?.label || k;
const industryOpts = (sel = '') => `<option value="">All industries</option>${state.meta.industries.map((i) => `<option value="${i.key}" ${i.key === sel ? 'selected' : ''}>${esc(i.label)}</option>`).join('')}`;
const radiusOpts = (sel = 25) => state.meta.radiusOptions.map((r) => `<option ${r == sel ? 'selected' : ''} value="${r}">${r} mi</option>`).join('');

function hbars(rows, { label = 'label', value = 'value', fmtv = fmt, max, tipf } = {}) {
  const m = max ?? Math.max(1, ...rows.map((r) => r[value] || 0));
  return rows.map((r) => `<div class="hbar" data-tip="${esc(tipf ? tipf(r) : `${r[label]}: ${fmtv(r[value])}`)}"><div class="lbl" title="${esc(r[label])}">${esc(r[label])}</div><div class="track"><div class="fill" style="width:${((r[value] || 0) / m) * 100}%"></div></div><div class="val">${fmtv(r[value])}</div></div>`).join('') || '<div class="empty">No data yet</div>';
}
function columnChart(points, { h = 150, key = 'discovered' } = {}) {
  const w = 600, pad = 22, max = Math.max(1, ...points.map((p) => p[key]));
  const bw = (w - pad) / points.length;
  const ticks = [0, Math.ceil(max / 2), max];
  return `<div class="chart"><svg viewBox="0 0 ${w} ${h + 20}" role="img" aria-label="Leads discovered per day">
    ${ticks.map((t) => { const y = h - (t / max) * (h - 10); return `<line class="gridline" x1="${pad}" x2="${w}" y1="${y}" y2="${y}"/><text x="0" y="${y + 4}">${t}</text>`; }).join('')}
    ${points.map((p, i) => { const bh = (p[key] / max) * (h - 10); const x = pad + i * bw + 2; return `<g data-tip="${esc(day(p.date))}: <b>${p[key]}</b> discovered"><rect x="${x - 2}" y="0" width="${bw}" height="${h}" fill="transparent"/><rect class="bar" x="${x}" y="${h - bh}" width="${Math.max(2, bw - 4)}" height="${bh}" rx="${Math.min(4, bh / 2)}"/></g>`; }).join('')}
    <text x="${pad}" y="${h + 16}">${day(points[0]?.date)}</text><text x="${w}" y="${h + 16}" text-anchor="end">Today</text></svg></div>`;
}

// ---------- shell ----------
// Sidebar, grouped by how often each page is used: daily work first, reports, then setup.
const ROUTES = [
  ['today', 'Today', 'inbox', 'Work'], ['prospects', 'Prospects', 'users', 'Work'], ['pipeline', 'Pipeline', 'kanban', 'Work'], ['outreach', 'Outreach', 'mail', 'Work'], ['speed', 'Speed to lead', 'clock', 'Work'],
  ['dashboard', 'Dashboard', 'dash', 'Insights'], ['revenue', 'Revenue', 'dollar', 'Insights'], ['map', 'Geo intelligence', 'map', 'Insights'],
  ['targeting', 'Territories & ICPs', 'target', 'Setup'], ['health', 'Deliverability', 'shield', 'Setup'], ['agents', 'AI agents', 'bot', 'Setup'], ['setup', 'Go live', 'rocket', 'Setup'], ['settings', 'Settings', 'gear', 'Setup']
];
function renderShell() {
  $('#app').innerHTML = `<div class="shell">
    <aside class="side" id="side"><div class="brand"><div class="logo">S</div>SkipAlphaBuzi</div>
      <nav class="nav">${['Work', 'Insights', 'Setup'].map((g) => `<div class="nav-group">${g}</div>${ROUTES.filter((r) => r[3] === g).map(([k, l, i]) => `<a href="#/${k}" data-r="${k}">${icon(i)}<span class="grow">${l}</span>${k === 'today' ? '<span class="nav-count" id="todaycount" hidden></span>' : ''}</a>`).join('')}`).join('')}</nav>
      <div class="foot">${state.meta.ai ? `AI: ${esc(state.meta.model)}` : 'AI: rules mode (no API key)'}<br>Signed in as ${esc(state.me.email)} · ${esc(state.me.role)}<br><a href="#" id="logout">Sign out</a></div></aside>
    <div class="main"><header class="top">
      <button class="icon-btn burger" id="burger" aria-label="Menu">${icon('menu')}</button>
      <div class="search">${icon('search')}<input type="text" id="gsearch" placeholder="Search prospects, ZIPs, industries…" aria-label="Search prospects"></div>
      ${state.meta.demo ? '<span class="badge demo">DEMO WORKSPACE</span>' : ''}
      <div class="right row"><div style="position:relative"><button class="icon-btn" id="bell" aria-label="Notifications">${icon('bell')}<span class="dot-count" id="ncount" hidden></span></button><div class="notif-pop" id="npop" hidden></div></div>
      <button class="icon-btn" id="theme" aria-label="Toggle dark mode">${icon('moon')}</button></div></header>
      <main class="page" id="page"></main></div></div>
    <div class="scrim" id="scrim"></div><aside class="drawer" id="drawer" aria-label="Prospect intelligence"></aside>
    <button class="fab" id="fab" aria-label="Open AI sales assistant">${icon('spark')}</button>
    <section class="assistant" id="asst" aria-label="AI sales assistant"></section>`;
  $('#logout').onclick = guard(async (e) => { e.preventDefault(); await post('/api/auth/logout'); location.hash = ''; location.reload(); });
  $('#theme').onclick = () => { const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); const n = cur === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = n; try { localStorage.setItem('sab-theme', n); } catch {} if (state.route === 'map') route(); };
  $('#burger').onclick = () => $('#side').classList.toggle('on');
  $('#scrim').onclick = closeDrawer;
  $('#fab').onclick = toggleAssistant;
  $('#gsearch').onkeydown = (e) => { if (e.key === 'Enter') { state.prospectQuery = { q: e.target.value }; location.hash = '#/prospects'; route(); } };
  $('#bell').onclick = guard(async () => { const p = $('#npop'); p.hidden = !p.hidden; if (!p.hidden) { await loadNotifs(); post('/api/notifications/read'); $('#ncount').hidden = true; } });
  document.addEventListener('click', (e) => { if (!e.target.closest('#bell') && !e.target.closest('#npop')) $('#npop').hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); $('#asst').classList.remove('on'); } });
  renderAssistant();
  loadNotifs();
}
async function refreshTodayCount() {
  try { const t = await api('/api/today'); const el = $('#todaycount'); if (el) { el.hidden = !t.urgent; el.textContent = t.urgent; } } catch { /* ignore */ }
}
async function loadNotifs() {
  refreshTodayCount();
  const n = await api('/api/notifications');
  const unread = n.filter((x) => !x.read).length;
  $('#ncount').hidden = !unread; $('#ncount').textContent = unread;
  $('#npop').innerHTML = n.length ? n.map((x) => `<div class="n ${x.read ? '' : 'unread'}" data-lead="${x.lead_id || ''}">${esc(x.title)}<div class="tiny muted">${ago(x.created_at)}${x.body ? ` · ${esc(x.body.slice(0, 90))}` : ''}</div></div>`).join('') : '<div class="empty">No notifications</div>';
  $$('#npop .n[data-lead]').forEach((el) => el.dataset.lead && (el.onclick = () => openLead(el.dataset.lead)));
}

const VIEWS = {};
// Scrollable tables must be reachable by keyboard; unlabeled controls get a name from their placeholder or first option.
function a11yPass(root) {
  $$('.tbl-wrap', root).forEach((el) => { if (!el.hasAttribute('tabindex')) { el.tabIndex = 0; el.setAttribute('role', 'region'); el.setAttribute('aria-label', el.closest('.card')?.querySelector('h2')?.textContent || 'Table'); } });
  $$('input, select, textarea', root).forEach((el) => {
    if (el.type === 'hidden' || el.getAttribute('aria-label') || el.closest('label') || (el.id && root.querySelector(`label[for="${el.id}"]`))) return;
    const name = el.placeholder || el.name || el.id;
    if (name) el.setAttribute('aria-label', name.replace(/[-_]/g, ' '));
  });
  $$('th', root).forEach((th) => { if (!th.textContent.trim() && !th.querySelector('.sr-only')) th.innerHTML += '<span class="sr-only">Actions</span>'; });
}
// Views often re-render themselves (after a save, a filter change, the drawer opening), so re-apply the
// pass whenever content is added, once per frame. It is idempotent, so its own edits settle immediately.
let a11yQueued = false;
new MutationObserver(() => { if (a11yQueued) return; a11yQueued = true; requestAnimationFrame(() => { a11yQueued = false; a11yPass(document); }); })
  .observe(document.body, { childList: true, subtree: true });

async function route() {
  const r = (location.hash.replace(/^#\/?/, '').split('?')[0] || 'today');
  state.route = VIEWS[r] ? r : 'today';
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.r === state.route));
  $('#side').classList.remove('on');
  const page = $('#page');
  page.innerHTML = '<div class="skeleton"></div>';
  try { await VIEWS[state.route](page); tickClocks(); a11yPass(page); } catch (e) { if (e.message !== 'Signed out') page.innerHTML = `<div class="callout err">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

const demoBanner = (show) => (show ? '<div class="demo-banner">◆ Includes demonstration data: businesses, signals and results marked DEMO are synthetic and are not real prospects or real performance.</div>' : '');
const demoFilter = () => `<div class="seg" id="demoseg">${[['', 'All data'], ['exclude', 'Live only'], ['only', 'Demo only']].map(([v, l]) => `<button data-v="${v}" class="${state.filters.demo === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
function bindDemoSeg(rerender) { $$('#demoseg button').forEach((b) => (b.onclick = () => { state.filters.demo = b.dataset.v; rerender(); })); }

// ---------- dashboard ----------
VIEWS.dashboard = async (page) => {
  const f = state.filters;
  const qs = new URLSearchParams(Object.entries({ demo: f.demo, industry: f.industry || '', zip: f.zip || '', from: f.from || '' }).filter(([, v]) => v)).toString();
  const [d, feed, ins, setup] = await Promise.all([api(`/api/dashboard?${qs}`), api('/api/activity?limit=25'), api('/api/insights'), !state.meta.demo && can('manager') ? api('/api/setup') : null]);
  const k = d.kpis;
  const kpi = (label, value, note = '', cls = '') => `<div class="card kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="note">${note}</div></div>`;
  const classColors = { hot: 'var(--hot)', warm: 'var(--warm)', cold: 'var(--cold)', low: 'var(--low)' };
  const totalCls = d.byClass.reduce((a, c) => a + c.count, 0) || 1;
  page.innerHTML = `${demoBanner(d.includesDemo)}${setup && !setup.ready ? `<div class="callout err" style="margin-bottom:14px"><b>Finish setup to work with real prospects:</b> ${setup.blockers.map(esc).join(', ')}. <a href="#/setup">Open the Go live checklist →</a></div>` : ''}
  <div class="page-head"><div><h1>Executive intelligence</h1><p>Discovery, qualification, outreach and revenue — computed live from your records.</p></div>
    <div class="right row">${demoFilter()}
      <select id="f-ind" aria-label="Industry filter">${industryOpts(f.industry)}</select>
      <input type="text" id="f-zip" placeholder="ZIP" value="${esc(f.zip || '')}" size="6" aria-label="ZIP filter">
      <select id="f-range" aria-label="Date range"><option value="">All time</option>${[7, 30, 90].map((n) => `<option value="${n}" ${f.range == n ? 'selected' : ''}>Last ${n} days</option>`).join('')}</select>
      <a class="btn" href="/api/export/leads.csv">Export CSV</a></div></div>
  <div class="kpis">
    ${kpi('Total discovered leads', fmt(k.totalLeads), `${fmt(k.newToday)} new today`, 'hero')}
    ${kpi('Qualified prospects', fmt(k.qualified), `${pct(k.totalLeads ? Math.round((k.qualified / k.totalLeads) * 1000) / 10 : null)} of discovered`)}
    ${kpi('Hot / warm leads', `${fmt(k.hot)} / ${fmt(k.warm)}`, 'Requires intent or engagement evidence')}
    ${d.speedToLead ? kpi('Median first response', fmtMin(d.speedToLead.medianMinutes), d.speedToLead.overdueNow ? `<span style="color:var(--bad-ink)">${d.speedToLead.overdueNow} overdue now</span>` : `${d.speedToLead.openNow} waiting · <a href="#/speed">queue →</a>`) : ''}
    ${d.speedToLead ? kpi('Responded within target', pct(d.speedToLead.metRate), `${fmt(d.speedToLead.judged)} response deadlines`) : ''}
    ${kpi('Outreach response rate', pct(k.responseRate), `${fmt(k.outreachSent)} sent`)}
    ${kpi('Appointment booking rate', pct(k.bookingRate), `${fmt(k.meetings)} meetings booked`)}
    ${kpi('Win rate', pct(k.winRate), `${fmt(k.won)} won · ${fmt(k.lost)} lost`)}
    ${kpi('Revenue generated', money(k.revenue), 'Closed-won value')}
    ${kpi('Pipeline value', money(k.pipelineValue), `${money(k.weightedPipeline)} probability-weighted`)}
    ${kpi('Cost per qualified lead', money(k.costPerQualifiedLead), k.totalCost == null ? 'Log costs to compute' : `${money(k.totalCost)} total cost`)}
    ${kpi('Customer acquisition cost', money(k.cac), k.cac == null ? 'Needs costs + a win' : 'Total cost ÷ customers won')}
    ${kpi('Avg. sales cycle', k.avgSalesCycleDays == null ? '—' : `${k.avgSalesCycleDays} days`, 'Discovery → closed won')}
  </div>
  <div class="bento" style="margin-top:14px">
    <div class="card span-8"><header><h2>Leads discovered per day</h2><span class="sub">Last 30 days</span></header>${columnChart(d.trend)}</div>
    <div class="card span-4"><header><h2>Lead classification</h2></header>
      <div class="stackbar" role="img" aria-label="Lead class distribution">${d.byClass.filter((c) => c.count).map((c) => `<div style="width:${(c.count / totalCls) * 100}%;background:${classColors[c.key]}" data-tip="${clsBadge(c.key).replace(/"/g, "'")} ${c.count}"></div>`).join('')}</div>
      <div class="legend">${d.byClass.map((c) => `<span><i style="background:${classColors[c.key]}"></i>${({ hot: 'Hot 80–100', warm: 'Warm 60–79', cold: 'Cold 30–59', low: 'Low 0–29' })[c.key]}: <b>${c.count}</b></span>`).join('')}</div>
      <p class="tiny muted" style="margin-top:12px">Warm and hot require verified buying intent or engagement. Contact data or inferred needs alone cap a lead at 59.</p>
      <h3 style="margin-top:14px">Insights</h3><ul class="tiny" style="padding-left:18px;margin:6px 0 0">${ins.insights.map((i) => `<li>${esc(i.text)}</li>`).join('')}</ul></div>
    <div class="card span-6 funnel"><header><h2>Pipeline conversion funnel</h2><span class="sub">Leads that reached each stage</span></header>
      ${hbars(d.funnel.map((s) => ({ ...s, rate: d.funnel[0].count ? Math.round((s.count / d.funnel[0].count) * 1000) / 10 : 0 })), { value: 'count', max: d.funnel[0]?.count, tipf: (r) => `${r.label}: ${r.count} (${r.rate}% of discovered)` })}</div>
    <div class="card span-6"><header><h2>Industry performance</h2><span class="sub">Leads · win rate</span></header>
      ${hbars(d.byIndustry.slice(0, 10), { value: 'leads', tipf: (r) => `${r.label}: ${r.leads} leads, ${r.qualified} qualified, ${r.won} won, win rate ${pct(r.winRate)}, revenue ${money(r.revenue)}` })}</div>
    <div class="card span-4"><header><h2>Leads by ZIP code</h2></header>${hbars(d.byZip.slice(0, 10).map((z) => ({ ...z, label: z.key })), { value: 'leads', tipf: (r) => `ZIP ${r.key}: ${r.leads} leads · ${r.qualified} qualified · win rate ${pct(r.winRate)}` })}</div>
    <div class="card span-4"><header><h2>Lead source effectiveness</h2></header><div class="tbl-wrap"><table><tr><th>Source</th><th class="n">Leads</th><th class="n">Qualified</th><th class="n">Won</th><th class="n">Win rate</th></tr>
      ${d.bySource.map((s) => `<tr><td>${esc(s.key)}</td><td class="n">${s.leads}</td><td class="n">${s.qualified}</td><td class="n">${s.won}</td><td class="n">${pct(s.winRate)}</td></tr>`).join('')}</table></div></div>
    <div class="card span-4"><header><h2>Real-time activity</h2></header><div class="feed">${feed.map((a) => `<div class="it ${a.type}"><span class="pip"></span><div><a href="#" data-lead="${a.lead_id}">${esc(a.business)}</a> ${a.is_demo ? demoBadge(1) : ''}<div class="tiny muted">${esc(a.detail || a.type)} · ${ago(a.at)}</div></div></div>`).join('') || '<div class="empty">No activity yet</div>'}</div></div>
    <div class="card span-7"><header><h2>AI agent performance</h2></header><div class="tbl-wrap"><table><tr><th>Agent</th><th class="n">Runs</th><th class="n">Items</th><th class="n">Errors</th><th class="n">Avg time</th><th>Last run</th></tr>
      ${d.agents.map((a) => `<tr><td>${esc(a.label)}</td><td class="n">${a.runs}</td><td class="n">${a.items}</td><td class="n">${a.errors ? `<span class="badge err">${a.errors}</span>` : 0}</td><td class="n">${a.avgMs == null ? '—' : `${a.avgMs} ms`}</td><td>${ago(a.lastRun)}</td></tr>`).join('')}</table></div></div>
    <div class="card span-5"><header><h2>Stalled opportunities</h2><span class="sub">Idle past stage limit</span></header>${d.stalled.length ? `<table>${d.stalled.map((s) => `<tr class="click" data-lead="${s.id}"><td>${esc(s.name)} ${demoBadge(s.is_demo)}<div class="tiny muted">${esc(stageLabel(s.stage))}</div></td><td class="n">${s.idleDays}d idle</td><td class="n">${money(s.value)}</td></tr>`).join('')}</table>` : '<div class="empty">Nothing stalled 🎉</div>'}</div>
  </div>`;
  bindDemoSeg(() => VIEWS.dashboard(page));
  $('#f-ind').onchange = (e) => { f.industry = e.target.value; VIEWS.dashboard(page); };
  $('#f-zip').onchange = (e) => { f.zip = e.target.value.trim(); VIEWS.dashboard(page); };
  $('#f-range').onchange = (e) => { f.range = e.target.value; f.from = e.target.value ? new Date(Date.now() - e.target.value * 864e5).toISOString() : ''; VIEWS.dashboard(page); };
  bindLeadLinks(page);
};
function bindLeadLinks(root) { $$('[data-lead]', root).forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); openLead(el.dataset.lead); })); }

// ---------- go live checklist ----------
VIEWS.setup = async (page) => {
  if (!can('manager')) { page.innerHTML = '<div class="empty">Only managers and admins can see the setup checklist.</div>'; return; }
  const d = await api('/api/setup');
  const groups = [...new Set(d.items.map((i) => i.group))];
  const icon = { pass: ['ok', '✓ Done'], warn: ['neutral', '! Recommended'], fail: ['err', '✕ Required'], todo: ['neutral', '○ To do'] };
  page.innerHTML = `<div class="page-head"><div><h1>Go live with real prospects</h1><p>Everything a real deployment needs, what's already in place, and how to fix the rest. See docs/GO-LIVE.md for the Render steps.</p></div></div>
  <div class="callout ${d.ready ? '' : 'err'}" style="margin-bottom:14px">${d.ready ? `<b>Ready for real prospects.</b> ${d.done} of ${d.total} items done — the rest are recommended improvements.` : `<b>Not ready yet:</b> ${d.blockers.map(esc).join(', ')}. ${d.done} of ${d.total} items done.`}</div>
  <div class="row" style="margin-bottom:14px"><div class="track grow" style="height:10px;background:var(--surface-2);border-radius:5px;overflow:hidden"><div style="height:100%;width:${(d.done / d.total) * 100}%;background:var(--good)"></div></div><span class="tiny num">${d.done}/${d.total}</span></div>
  ${groups.map((g) => `<div class="card" style="margin-bottom:14px"><header><h2>${esc(g)}</h2></header><div class="checks">${d.items.filter((i) => i.group === g).map((i) => `<div class="check"><div class="row"><b>${esc(i.label)}</b><span class="badge ${icon[i.status][0]}">${icon[i.status][1]}</span></div>
    <div class="tiny" style="overflow-wrap:anywhere">${esc(i.detail || '')}${i.status !== 'pass' && i.fix ? `<div class="muted">How: ${esc(i.fix)}${i.link ? ` <a href="${i.link}">Open →</a>` : ''}</div>` : ''}</div></div>`).join('')}</div></div>`).join('')}`;
};

// ---------- in-app dialogs (replace the browser's prompt/confirm boxes) ----------
/**
 * fields: [{ name, label, type: text|textarea|number|datetime-local|select, value, required, placeholder, options: [[value, label]], rows, min, step }]
 * Resolves to the entered values, or null when cancelled (Cancel button or Escape).
 */
function formDialog({ title, intro = '', fields = [], ok = 'Save', danger = false }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    const input = (f) => (f.type === 'textarea'
      ? `<textarea name="${f.name}" rows="${f.rows || 4}" ${f.required ? 'required' : ''} placeholder="${esc(f.placeholder || '')}">${esc(f.value ?? '')}</textarea>`
      : f.type === 'select'
        ? `<select name="${f.name}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
        : `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(f.value ?? '')}" ${f.required ? 'required' : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.step ? `step="${f.step}"` : ''} placeholder="${esc(f.placeholder || '')}">`);
    d.innerHTML = `<form method="dialog" class="stack"><h2>${esc(title)}</h2>${intro ? `<p class="tiny muted" style="margin:0">${esc(intro)}</p>` : ''}
      ${fields.map((f) => `<label class="f">${esc(f.label)}${input(f)}</label>`).join('')}
      <div class="row"><button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(ok)}</button><button class="btn" value="cancel" formnovalidate>Cancel</button></div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => {
      const vals = Object.fromEntries(new FormData(d.querySelector('form')));
      const accepted = d.returnValue === 'ok';
      d.remove();
      resolve(accepted ? vals : null);
    });
    d.showModal();
    d.querySelector('input, textarea, select')?.focus();
  });
}
const confirmDialog = async (title, intro, ok = 'Confirm', danger = false) => Boolean(await formDialog({ title, intro, ok, danger }));
const localDateTime = (ms) => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
async function askMeeting(name) {
  const v = await formDialog({ title: `Book a meeting${name ? ` with ${name}` : ''}`, fields: [{ name: 'at', label: 'Date and time', type: 'datetime-local', value: localDateTime(Date.now() + 2 * 864e5), required: true }], ok: 'Book meeting' });
  return v ? new Date(v.at).toISOString() : null;
}
/** null = cancelled; undefined = no value entered. */
async function askDealValue(current) {
  const v = await formDialog({ title: 'Close as won', intro: 'The deal value feeds the revenue reports.', fields: [{ name: 'value', label: 'Deal value (USD)', type: 'number', min: 0, step: 'any', value: current || '' }], ok: 'Close as won' });
  return v ? (v.value === '' ? undefined : Number(v.value)) : null;
}
/** Asks the follow-up a stage needs (lost reason / won value). Resolves to request params, or null if cancelled. */
async function stageParams(stage, name, currentValue) {
  if (stage === 'lost') { const lost = await askLostReason(name); return lost ? { ...lost } : null; }
  if (stage === 'won') { const value = await askDealValue(currentValue); return value === null ? null : { value }; }
  return {};
}

// ---------- lost-reason dialog ----------
/** Resolves to { reasonCode, reason } or null if cancelled. */
function askLostReason(name) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    d.innerHTML = `<form method="dialog" class="stack"><h2>Why was ${esc(name)} lost?</h2><p class="tiny muted">Standard reasons feed the Revenue reports and targeting.</p>
      <div class="stack">${Object.entries(state.meta.lostReasons).map(([k, v], i) => `<label class="row"><input type="radio" name="code" value="${k}" ${i === 0 ? 'required' : ''}> ${esc(v)}</label>`).join('')}</div>
      <label class="f">Note (optional)<input type="text" name="note" maxlength="200" placeholder="e.g. went with a cheaper local agency"></label>
      <div class="row"><button class="btn primary" value="ok">Close as lost</button><button class="btn" value="cancel" formnovalidate>Cancel</button></div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => {
      const f = new FormData(d.querySelector('form'));
      const ok = d.returnValue === 'ok' && f.get('code');
      d.remove();
      resolve(ok ? { reasonCode: f.get('code'), reason: (f.get('note') || '').trim() || undefined } : null);
    });
    d.showModal();
  });
}

// ---------- closed-loop revenue ----------
const CAL = { good: ['ok', 'Scores predict wins'], fair: ['neutral', 'Scores predict wins somewhat'], weak: ['err', 'Scores barely predict wins'], inverted: ['err', 'Score bands are out of order'], insufficient: ['neutral', 'Not enough closed deals yet'] };
VIEWS.revenue = async (page) => {
  const demo = state.filters.demo || '';
  const dim = state.revDim ||= 'source';
  const bands = state.revBands ||= 'decile';
  const flowBy = state.revFlow || '';
  const [by, value] = flowBy ? flowBy.split(':') : [null, null];
  const [r, flow, team] = await Promise.all([api(`/api/revenue?demo=${demo}&dimension=${dim}&bands=${bands}`), api(`/api/revenue/flow?demo=${demo}${by ? `&by=${by}&value=${encodeURIComponent(value)}` : ''}`), api('/api/team')]);
  const t = r.attribution.totals, c = r.calibration, m = r.model, lr = r.lostReasons;
  const [ccls, clabel] = CAL[c.status];
  const maxBand = Math.max(1, ...c.bands.map((b) => b.closed));
  page.innerHTML = `${demoBanner(r.attribution.includesDemo || c.includesDemo)}
  <div class="page-head"><div><h1>Revenue</h1><p>Where revenue comes from, why deals are lost, where they stall, and whether lead scores actually predict wins.</p></div><div class="right row">${demoFilter()}</div></div>
  <div class="kpis">
    ${kpiCard('Revenue won', money(t.revenue), `${fmt(t.won)} deals · ${pct(t.winRate)} win rate`, 'hero')}
    ${kpiCard('Average deal', money(t.avgDeal), `${fmt(t.closed)} closed deals`)}
    ${kpiCard('Cost per won deal', money(t.costPerWon), t.cost == null ? 'Log costs to compute' : `${money(t.cost)} total cost`)}
    ${kpiCard('Revenue per lead discovered', money(t.revenuePerLead), `${fmt(t.leads)} leads`)}
    ${kpiCard('Median sales cycle', t.medianCycleDays == null ? '—' : `${t.medianCycleDays} days`, 'Discovered → won')}
    ${kpiCard('Score accuracy', c.auc == null ? '—' : c.auc.toFixed(2), '0.5 = coin flip · 0.7+ good')}
  </div>
  <div class="bento" style="margin-top:14px">
    <div class="card span-12"><header><h2>Does the lead score predict wins?</h2><span class="badge ${ccls}">${clabel}</span>
      <div class="seg right" id="bandseg"><button data-b="decile" class="${bands === 'decile' ? 'on' : ''}">10-point bands</button><button data-b="class" class="${bands === 'class' ? 'on' : ''}">Hot / warm / cold</button></div></header>
      <div class="callout ${c.status === 'good' ? '' : c.status === 'fair' || c.status === 'insufficient' ? 'warn' : 'err'} tiny">${esc(c.message)}</div>
      <div class="tbl-wrap" style="margin-top:10px"><table><tr><th>Score at qualification</th><th class="n">Leads</th><th class="n">Reached a meeting</th><th class="n">Closed</th><th>Win rate (of closed)</th><th class="n">Revenue</th></tr>
      ${c.bands.filter((b) => b.leads || bands === 'class').map((b) => `<tr><td>${esc(b.label)}</td><td class="n">${b.leads}</td><td class="n">${pct(b.meetingRate)}</td><td class="n">${b.closed}</td>
        <td><div class="hbar" style="grid-template-columns:1fr auto;padding:0"><div class="track"><div class="fill" style="width:${b.winRate || 0}%;opacity:${b.enough ? 1 : 0.4}"></div></div><div class="val">${b.closed ? pct(b.winRate) : '—'}${b.closed && !b.enough ? ' *' : ''}</div></div></td><td class="n">${money(b.revenue)}</td></tr>`).join('')}</table></div>
      <p class="tiny muted">Uses the score each lead had <b>when it qualified</b>, before any replies or meetings, so the check is fair. ${c.missingSnapshot ? `${c.missingSnapshot} closed deals have no recorded qualification score and are left out. ` : ''}* fewer than the minimum closed deals in that band.${r.demoMode ? ' Demo outcomes are generated independently of scores, so the demo shows roughly what an uncalibrated score looks like.' : ''}</p></div>
    <div class="card span-8"><header><h2>Where revenue comes from</h2><select id="dimsel" class="right" aria-label="Group by">${Object.entries(r.dimensions).map(([k, v]) => `<option value="${k}" ${k === dim ? 'selected' : ''}>By ${esc(v.toLowerCase())}</option>`).join('')}</select></header>
      <div class="tbl-wrap"><table><tr><th>${esc(r.attribution.label)}</th><th class="n">Leads</th><th class="n">Won</th><th class="n">Lost</th><th class="n">Win rate</th><th class="n">Revenue</th><th class="n">Avg deal</th><th class="n">Rev / lead</th><th class="n">Cost / won</th><th class="n">Cycle</th></tr>
      ${r.attribution.rows.map((x) => `<tr><td>${esc(x.key)}</td><td class="n">${x.leads}</td><td class="n">${x.won}</td><td class="n">${x.lost}</td><td class="n">${pct(x.winRate)}</td><td class="n">${money(x.revenue)}</td><td class="n">${money(x.avgDeal)}</td><td class="n">${money(x.revenuePerLead)}</td><td class="n">${money(x.costPerWon)}</td><td class="n">${x.medianCycleDays == null ? '—' : `${x.medianCycleDays}d`}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">No data</td></tr>'}</table></div>
      <p class="tiny muted">${esc(r.attribution.costNote)} Campaign and variant use the first message sent.</p></div>
    <div class="card span-4"><header><h2>Why deals are lost</h2><span class="sub">${lr.total} deals</span></header>
      ${lr.byReason.length ? hbars(lr.byReason.map((x) => ({ label: x.label, value: x.count, share: x.share, top: x.topIndustries })), { tipf: (x) => `${x.label}: ${x.value} (${x.share}%)${x.top.length ? ` · most in ${x.top.map(([k, v]) => `${k} (${v})`).join(', ')}` : ''}` }) : '<div class="empty">No lost deals yet</div>'}
      ${lr.recommendation ? `<div class="callout tiny" style="margin-top:10px"><b>Suggestion:</b> ${esc(lr.recommendation)}</div>` : ''}
      ${lr.uncategorized ? `<p class="tiny muted">${lr.uncategorized} older lost deals have only a free-text reason (counted as Other).</p>` : ''}</div>
    <div class="card span-12"><header><h2>Where deals stall</h2><span class="sub">${flow.leads} leads</span>
      <select id="flowsel" class="right" aria-label="Filter"><option value="">Everyone</option>${team.map((u) => `<option value="owner:${u.id}" ${flowBy === `owner:${u.id}` ? 'selected' : ''}>Owner: ${esc(u.name || u.email)}</option>`).join('')}${state.meta.industries.map((i) => `<option value="industry:${i.key}" ${flowBy === `industry:${i.key}` ? 'selected' : ''}>Industry: ${esc(i.label)}</option>`).join('')}</select></header>
      ${flow.bottleneck ? `<div class="callout warn tiny">Biggest drop-off: <b>${esc(stageLabel(flow.bottleneck.stage))}</b> — only ${flow.bottleneck.advanceRate}% move on (median ${flow.bottleneck.medianDays ?? '—'} days there).</div>` : ''}
      <div class="tbl-wrap" style="margin-top:10px"><table><tr><th>Stage</th><th class="n">Entered</th><th>Moved on</th><th class="n">Median days in stage</th><th class="n">There now</th></tr>
      ${flow.stages.filter((x) => x.entered).map((x) => `<tr ${flow.bottleneck?.stage === x.stage ? 'style="background:color-mix(in srgb, var(--warn) 10%, transparent)"' : ''}><td>${esc(stageLabel(x.stage))}</td><td class="n">${x.entered}</td>
        <td><div class="hbar" style="grid-template-columns:1fr auto;padding:0"><div class="track"><div class="fill" style="width:${x.advanceRate || 0}%"></div></div><div class="val">${pct(x.advanceRate)}</div></div></td><td class="n">${x.medianDays ?? '—'}</td><td class="n">${x.current}</td></tr>`).join('')}</table></div>
      <div class="bento" style="margin-top:12px">
        <div class="span-6"><h3>By owner</h3><table><tr><th>Owner</th><th class="n">Leads</th><th class="n">Meeting rate</th><th class="n">Win rate</th></tr>${flow.byOwner.map((o) => `<tr><td>${esc(o.label)}</td><td class="n">${o.leads}</td><td class="n">${pct(o.meetingRate)}</td><td class="n">${pct(o.winRate)}</td></tr>`).join('')}</table></div>
        <div class="span-6"><h3>By industry</h3><table><tr><th>Industry</th><th class="n">Leads</th><th class="n">Meeting rate</th><th class="n">Win rate</th></tr>${flow.byIndustry.slice(0, 8).map((o) => `<tr><td>${esc(state.meta.industries.find((i) => i.key === o.label)?.label || o.label)}</td><td class="n">${o.leads}</td><td class="n">${pct(o.meetingRate)}</td><td class="n">${pct(o.winRate)}</td></tr>`).join('')}</table></div>
      </div></div>
    <div class="card span-12"><header><h2>Scoring trained on your own deals</h2></header>
      <p class="tiny">Once there are enough closed deals, the app can learn which factors actually predicted your wins and suggest new scoring weights. It only recommends them if they rank deals it didn't train on better than the current weights.</p>
      <div class="row" style="margin:8px 0"><div class="track grow" style="height:10px;background:var(--surface-2);border-radius:5px;overflow:hidden"><div style="height:100%;width:${Math.min(100, (m.closedWithSnapshots / m.required) * 100)}%;background:var(--accent)"></div></div><span class="tiny num">${m.closedWithSnapshots} / ${m.required} closed live deals</span></div>
      ${can('manager') ? `<button class="btn sm" id="train" ${m.ready ? '' : 'disabled'}>Train on closed deals</button>` : ''} ${m.ready ? '' : '<span class="tiny muted">Available once the target is reached (demo deals never count).</span>'}
      ${m.lastModel ? `<div style="margin-top:12px"><div class="callout ${m.lastModel.recommend ? '' : 'warn'} tiny">${esc(m.lastModel.note)} Accuracy on held-out deals: current ${m.lastModel.currentAuc ?? '—'} → learned ${m.lastModel.learnedAuc ?? '—'} (trained on ${m.lastModel.trainedOn}, tested on ${m.lastModel.holdout}, ${ago(m.lastModel.trainedAt)}).</div>
        ${m.lastModel.weights ? `<table style="margin-top:8px"><tr><th>Factor</th><th class="n">Current weight</th><th class="n">Learned weight</th></tr>${Object.keys(m.lastModel.weights).map((k) => `<tr><td>${esc(k)}</td><td class="n">${m.lastModel.currentWeights[k]}</td><td class="n"><b>${m.lastModel.weights[k]}</b></td></tr>`).join('')}</table>` : ''}
        ${can('admin') && m.lastModel.recommend ? '<button class="btn sm primary" id="applymodel" style="margin-top:8px">Apply learned weights & re-score all leads</button>' : ''}</div>` : ''}</div>
  </div>`;
  bindDemoSeg(() => VIEWS.revenue(page));
  $('#dimsel').onchange = (e) => { state.revDim = e.target.value; VIEWS.revenue(page); };
  $('#flowsel').onchange = (e) => { state.revFlow = e.target.value; VIEWS.revenue(page); };
  $$('#bandseg button').forEach((b) => (b.onclick = () => { state.revBands = b.dataset.b; VIEWS.revenue(page); }));
  const tr = $('#train'); if (tr) tr.onclick = guard(async () => { tr.disabled = true; tr.textContent = 'Training…'; await post('/api/revenue/model/train'); VIEWS.revenue(page); });
  const ap = $('#applymodel'); if (ap) ap.onclick = guard(async () => { if (!(await confirmDialog('Apply learned weights?', 'Replace the scoring weights with the learned ones and re-score every lead.', 'Apply weights'))) return; await post('/api/revenue/model/apply'); toast('Learned weights applied; all leads re-scored'); VIEWS.revenue(page); });
};

// ---------- deliverability helpers ----------
const VERIFY = { valid: ['ok', 'Verified'], risky: ['neutral', 'Risky'], invalid: ['err', 'Invalid'], unknown: ['neutral', 'Not checked'], unverified: ['neutral', 'Unverified'] };
const verifyBadge = (st, reason) => { const [cls, label] = VERIFY[st] || VERIFY.unverified; return `<span class="badge ${cls}" title="${esc(reason || '')}">${st === 'valid' ? '✓ ' : st === 'invalid' ? '✕ ' : ''}${label}</span>`; };
const CHECK = { pass: ['ok', '✓', 'Pass'], warn: ['neutral', '!', 'Needs attention'], fail: ['err', '✕', 'Fail'] };
const checkBadge = (st) => { const [cls, ic, label] = CHECK[st] || CHECK.warn; return `<span class="badge ${cls}">${ic} ${label}</span>`; };
const deliveryBadge = (o) => (o.complained_at ? '<span class="badge err">Spam complaint</span>' : o.bounce_type === 'hard' ? '<span class="badge err">Hard bounce</span>' : o.bounce_type === 'soft' ? '<span class="badge neutral">Soft bounce</span>' : o.delivery_status === 'delivered' || o.delivery_status === 'opened' || o.delivery_status === 'clicked' ? '<span class="badge ok">Delivered</span>' : '');
const closedBadge = (b) => (b.status === 'closed' ? `<span class="badge err" title="${esc(b.status_reason || '')}">Closed</span>` : '');
const pausedBanner = (p) => (p ? `<div class="callout err" style="margin-bottom:14px"><b>Outreach sending is paused.</b> ${esc(p.reason)} <span class="tiny muted">since ${new Date(p.at).toLocaleString()}</span> <a href="#/health">Review deliverability →</a></div>` : '');

// ---------- deliverability & data quality ----------
VIEWS.health = async (page) => {
  const demo = state.filters.demo || '';
  const [d, q] = await Promise.all([api(`/api/deliverability?demo=${demo}`), api(`/api/data-quality?demo=${demo}`)]);
  const h = d.health, L = h.limits;
  const over = (v, lim) => v != null && v > lim;
  const v = q.verification;
  const vTotal = Object.values(v).reduce((a, b) => a + b, 0) || 1;
  const vColors = { valid: 'var(--good)', risky: 'var(--warn)', invalid: 'var(--bad)', unknown: 'var(--low)', unverified: 'var(--border)' };
  const issueOrder = ['possibly_closed', 'invalid_email', 'no_contact', 'unverified_email', 'stale', 'missing_address', 'low_confidence_industry', 'closed'];
  page.innerHTML = `${demoBanner(h.includesDemo || q.includesDemo)}
  <div class="page-head"><div><h1>Deliverability & data quality</h1><p>Keep outreach out of spam folders and records accurate. Sending pauses on its own if bounces or spam complaints go over safe limits.</p></div><div class="right row">${demoFilter()}</div></div>
  ${d.paused ? `<div class="callout err" style="margin-bottom:14px"><b>Outreach sending is paused.</b> ${esc(d.paused.reason)}<div class="tiny" style="margin-top:4px">Fix the cause (clean the list, check targeting and copy, confirm DNS records), then resume.</div>${can('admin') ? '<button class="btn sm" id="resume" style="margin-top:8px">Resume sending</button>' : '<div class="tiny muted">An admin can resume sending.</div>'}</div>` : ''}
  <div class="kpis">
    ${kpiCard(`Sent (last ${h.windowDays} days)`, fmt(h.sent), `${pct(h.deliveredRate)} confirmed delivered`)}
    ${kpiCard('Hard bounce rate', `<span style="color:${over(h.bounceRate, L.maxBounceRate) ? 'var(--bad)' : 'inherit'}">${pct(h.bounceRate)}</span>`, `limit ${L.maxBounceRate}% · ${h.hardBounces} hard, ${h.softBounces} soft`)}
    ${kpiCard('Spam complaint rate', `<span style="color:${over(h.complaintRate, L.maxComplaintRate) ? 'var(--bad)' : 'inherit'}">${pct(h.complaintRate)}</span>`, `limit ${L.maxComplaintRate}% · ${h.complaints} complaints`)}
    ${kpiCard("Today's send limit", d.cap.warmup ? `${d.sentToday} / ${d.cap.cap}` : `${d.sentToday} / ${d.cap.cap}`, d.cap.warmup ? `Warm-up day ${d.cap.day + 1}` : 'Daily cap')}
    ${kpiCard('Average record quality', q.averageScore == null ? '—' : `${q.averageScore}/100`, `${pct(q.freshShare)} refreshed recently`)}
  </div>
  <p class="tiny muted">Automatic pause watches live sends only: ${d.liveHealth.sent} live sends in the window${d.liveHealth.sent < L.minSample ? ` (bounce-rate checks start at ${L.minSample})` : ''}. Delivery data comes from your email provider's webhook.</p>
  <div class="bento" style="margin-top:8px">
    <div class="card span-7"><header><h2>Sending domain</h2>${d.domain?.simulated ? '<span class="badge demo">SIMULATED</span>' : ''}<span class="sub">${esc(d.domain?.domain || 'no sender set')} · checked ${ago(d.domain?.checkedAt)}</span>${can('manager') ? '<button class="btn sm right" id="domcheck">Re-check</button>' : ''}</header>
      ${d.domain ? `<div class="checks">${d.domain.checks.map((c) => `<div class="check"><div class="row"><b>${esc(c.label)}</b>${checkBadge(c.status)}</div><div class="tiny" style="overflow-wrap:anywhere">${esc(c.detail || '')}${c.fix ? `<div class="muted">Fix: ${esc(c.fix)}</div>` : ''}</div></div>`).join('')}</div>` : '<div class="empty">Not checked yet — click Re-check.</div>'}
      <p class="tiny muted">Gmail and Yahoo require SPF, DKIM and DMARC plus one-click unsubscribe for bulk senders, and expect spam complaints to stay well under 0.3%.</p></div>
    <div class="card span-5"><header><h2>Email verification</h2><span class="sub">${fmt(q.emails)} addresses</span></header>
      <div class="stackbar" role="img" aria-label="Email verification breakdown">${Object.entries(v).filter(([, n]) => n).map(([k, n]) => `<div style="width:${(n / vTotal) * 100}%;background:${vColors[k]}" data-tip="${esc(VERIFY[k][1])}: ${n}"></div>`).join('')}</div>
      <div class="legend">${Object.entries(v).map(([k, n]) => `<span><i style="background:${vColors[k]}"></i>${esc(VERIFY[k][1])}: <b>${n}</b></span>`).join('')}</div>
      <p class="tiny muted" style="margin-top:10px">Verified = well-formed, not disposable, and the domain has a mail server. It can't prove the mailbox exists; bounces from real sends mark addresses invalid automatically. ${pct(q.verifiedRecentlyShare)} checked within the re-verify window.</p>
      ${can('rep') ? '<button class="btn sm" id="verifyall">Verify unchecked & stale emails</button>' : ''}<div id="verifyres" class="tiny" style="margin-top:6px"></div></div>
    <div class="card span-12"><header><h2>Data quality issues</h2><span class="sub">${fmt(q.records)} records · worst first</span></header>
      <div class="kpis">${issueOrder.filter((k) => q.issues[k]).map((k) => `<button class="card kpi" style="text-align:left;cursor:pointer" data-issue="${k}"><div class="label">${esc(q.issues[k].label)}</div><div class="value" style="font-size:20px">${fmt(q.issues[k].count)}</div></button>`).join('')}</div>
      <div id="issuelist" style="margin-top:12px"></div></div>
    <div class="card span-7"><header><h2>Recent bounces & complaints</h2></header>${d.recent.length ? `<div class="tbl-wrap"><table><tr><th>Prospect</th><th>Message</th><th>What happened</th><th>When</th></tr>${d.recent.map((r) => `<tr class="click" data-lead="${r.lead_id}"><td>${esc(r.name)} ${demoBadge(r.is_demo)}</td><td class="tiny">${esc(r.subject)}</td><td>${deliveryBadge(r)}</td><td class="tiny">${ago(r.complained_at || r.bounced_at)}</td></tr>`).join('')}</table></div>` : '<div class="empty">None — nice.</div>'}</div>
    <div class="card span-5"><header><h2>Connect delivery events</h2></header>
      <p class="tiny">Sending via <b>${d.provider === 'resend' ? 'Resend' : 'your own mailbox (manual)'}</b>. To receive bounces and complaints automatically, add this webhook in your email provider:</p>
      <input type="text" readonly value="${esc(d.webhook.url)}" style="width:100%" aria-label="Webhook address">
      <p class="tiny muted">Resend: subscribe to <i>email.delivered, email.bounced, email.complained</i> and set <code>RESEND_WEBHOOK_SECRET</code> (${d.webhook.signed ? 'configured ✓' : 'not set'}). Other tools: POST <code>{ "event": "bounce" | "complaint" | "delivered", "email": "...", "bounceType": "hard" | "soft" }</code> with the <code>x-api-key</code> header (${d.webhook.apiKey ? 'configured ✓' : 'set INGEST_API_KEY'}).</p></div>
  </div>`;
  bindDemoSeg(() => VIEWS.health(page));
  bindLeadLinks(page);
  const showIssue = (k) => {
    const it = q.issues[k];
    $$('[data-issue]', page).forEach((b) => (b.style.outline = b.dataset.issue === k ? '2px solid var(--accent)' : ''));
    $('#issuelist').innerHTML = it.items.length ? `<table><tr><th>Business</th><th class="n">Quality</th><th>Stage</th><th></th></tr>${it.items.map((x) => `<tr><td><a href="#" data-lead="${x.leadId}">${esc(x.name)}</a> ${demoBadge(x.isDemo)}</td><td class="n">${x.score}</td><td class="tiny">${esc(stageLabel(x.stage || ''))}</td>
      <td>${k === 'possibly_closed' && can('rep') ? `<button class="btn sm danger" data-close="${x.businessId}">Mark closed</button>` : k === 'closed' && can('rep') ? `<button class="btn sm" data-reopen="${x.businessId}">Reopen</button>` : ''}</td></tr>`).join('')}</table>${it.count > it.items.length ? `<div class="tiny muted">Showing ${it.items.length} of ${it.count}</div>` : ''}` : '<div class="empty">No records with this issue</div>';
    bindLeadLinks($('#issuelist'));
    $$('[data-close]', page).forEach((b) => (b.onclick = guard(async () => { const v = await formDialog({ title: 'Mark business closed', intro: 'Outreach to it will be blocked and queued messages cancelled.', fields: [{ name: 'reason', label: 'Why do you believe it closed?', placeholder: 'e.g. website gone, phone disconnected' }], ok: 'Mark closed', danger: true }); if (v === null) return; const r = v.reason; await post(`/api/businesses/${b.dataset.close}/close`, { reason: r || 'Closed' }); toast('Marked closed — outreach blocked'); VIEWS.health(page); })));
    $$('[data-reopen]', page).forEach((b) => (b.onclick = guard(async () => { await post(`/api/businesses/${b.dataset.reopen}/reopen`); toast('Reopened'); VIEWS.health(page); })));
  };
  $$('[data-issue]', page).forEach((b) => (b.onclick = () => showIssue(b.dataset.issue)));
  const first = issueOrder.find((k) => q.issues[k]?.count); if (first) showIssue(first);
  const rs = $('#resume'); if (rs) rs.onclick = guard(async () => { if (!(await confirmDialog('Resume sending?', 'Make sure the cause has been fixed first.', 'Resume sending'))) return; await post('/api/deliverability/resume'); toast('Sending resumed'); VIEWS.health(page); });
  const dc = $('#domcheck'); if (dc) dc.onclick = guard(async () => { dc.disabled = true; dc.textContent = 'Checking…'; await post('/api/deliverability/domain-check'); VIEWS.health(page); });
  const va = $('#verifyall'); if (va) va.onclick = guard(async () => { va.disabled = true; va.textContent = 'Verifying…'; const r = await post('/api/data-quality/verify', { limit: 300 }); $('#verifyres').textContent = `Checked ${r.checked}: ${r.valid} verified, ${r.risky} risky, ${r.invalid} invalid, ${r.unknown} couldn't be checked.`; va.textContent = 'Done'; });
};

// ---------- today ----------
VIEWS.today = async (page) => {
  const scope = state.todayScope || 'mine';
  const d = await api(`/api/today?scope=${scope}`);
  const hello = (() => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; })();
  const first = (state.me.name && state.me.name !== 'Admin' ? state.me.name : state.me.email).split(/[ @.]/)[0];
  const tone = { err: 'var(--bad)', warn: 'var(--warn)', neutral: 'var(--accent)' };
  const itemActions = (it) => it.actions.map((a) => ({
    respond: can('rep') ? respondButtons(it.leadId).replace('style="margin-top:8px"', '') : '',
    meeting: can('rep') ? `<button class="btn sm" data-meet="${it.leadId}">Book meeting</button>` : '',
    done: can('rep') ? `<button class="btn sm primary" data-done-task="${it.taskId}">Done</button>` : '',
    review: `<button class="btn sm primary" data-lead="${it.leadId}">Review</button>`,
    draft: can('rep') ? `<button class="btn sm primary" data-draft="${it.leadId}">Draft outreach</button>` : '',
    open: `<button class="btn sm" data-lead="${it.leadId}">Open</button>`
  })[a] || '').join('');
  page.innerHTML = `<div class="page-head"><div><h1>${hello}, ${esc(first)}</h1><p>${d.total ? `${d.urgent ? `<b>${d.urgent} need you now</b> · ` : ''}${d.total} item${d.total === 1 ? '' : 's'} in total, most important first.` : 'Nothing needs you right now.'}</p></div>
    ${can('manager') ? `<div class="right seg" id="scopeseg"><button data-s="mine" class="${scope === 'mine' ? 'on' : ''}">My work</button><button data-s="team" class="${scope === 'team' ? 'on' : ''}">Whole team</button></div>` : ''}</div>
    ${d.alerts.map((a) => `<div class="callout ${a.tone}" style="margin-bottom:12px">${esc(a.text)} ${a.link ? `<a href="${a.link}">Fix →</a>` : ''}</div>`).join('')}
    ${d.groups.length ? d.groups.map((g) => `<section class="card today-group" style="margin-bottom:14px;border-left:3px solid ${tone[g.tone]}">
      <header><h2>${esc(g.title)}</h2><span class="nav-count" style="background:color-mix(in srgb, ${tone[g.tone]} 16%, transparent);color:color-mix(in srgb, ${tone[g.tone]} 65%, var(--text))">${g.count}</span><span class="sub">${esc(g.hint)}</span></header>
      ${g.items.map((it) => `<div class="today-item">
        <div class="grow" style="min-width:0"><div class="row" style="gap:6px"><a href="#" data-lead="${it.leadId || ''}"><b>${esc(it.name)}</b></a>${demoBadge(it.isDemo)}${it.cls ? clsBadge(it.cls) : ''}${it.due ? clock(it.due) : ''}${it.score != null ? `<span class="tiny muted">score ${it.score}</span>` : ''}</div>
          <div class="tiny muted" style="margin-top:2px;overflow-wrap:anywhere">${esc(it.detail || '')}${it.at ? ` · ${ago(it.at)}` : ''}</div></div>
        <div class="row today-actions">${itemActions(it)}</div></div>`).join('')}
      ${g.count > g.items.length ? `<div class="tiny muted">+${g.count - g.items.length} more</div>` : ''}</section>`).join('')
    : `<div class="card empty" style="padding:40px"><div style="font-size:28px">✓</div><h2 style="margin:8px 0">You're all caught up</h2><p>New requests, replies and hot leads will show up here.</p>
        <div class="row" style="justify-content:center;margin-top:12px"><a class="btn" href="#/targeting">Find more prospects</a><a class="btn" href="#/prospects">Browse prospects</a><a class="btn" href="#/dashboard">See the dashboard</a></div></div>`}`;
  $$('#scopeseg button', page).forEach((b) => (b.onclick = () => { state.todayScope = b.dataset.s; VIEWS.today(page); }));
  bindLeadLinks(page);
  bindRespond(page, () => { VIEWS.today(page); refreshTodayCount(); });
  $$('[data-done-task]', page).forEach((b) => (b.onclick = guard(async () => { await post(`/api/tasks/${b.dataset.doneTask}/done`); toast('Task done'); VIEWS.today(page); refreshTodayCount(); })));
  $$('[data-draft]', page).forEach((b) => (b.onclick = guard(async (e) => { e.stopPropagation(); b.disabled = true; b.textContent = 'Drafting…'; await post(`/api/leads/${b.dataset.draft}/outreach`, {}); toast('Draft added — approve it under "Drafts to approve"'); VIEWS.today(page); })));
  $$('[data-meet]', page).forEach((b) => (b.onclick = guard(async () => { const at = await askMeeting(); if (!at) return; await post(`/api/leads/${b.dataset.meet}/meeting`, { at }); toast('Meeting booked'); VIEWS.today(page); refreshTodayCount(); })));
  tickClocks();
  refreshTodayCount();
};

// ---------- speed to lead ----------
VIEWS.speed = async (page) => {
  const demo = state.filters.demo || '';
  const [q, st, team] = await Promise.all([api(`/api/sla/queue?demo=${demo}`), api(`/api/sla/stats?demo=${demo}`), can('manager') ? api('/api/team') : []]);
  const overdue = q.open.filter((r) => r.status === 'breached').length;
  const ownerCell = (r) => (can('manager') && team.length
    ? `<select data-assign="${r.id}" aria-label="Owner">${team.map((u) => `<option value="${u.id}" ${u.id === r.owner_id ? 'selected' : ''}>${esc(u.name || u.email)}</option>`).join('')}</select>`
    : esc(r.owner_name || r.owner_email || 'Unassigned'));
  const withData = st.buckets.filter((b) => b.n);
  page.innerHTML = `${demoBanner(st.includesDemo || q.open.some((r) => r.is_demo))}
  <div class="page-head"><div><h1>Speed to lead</h1><p>Bookings, consultation requests, form fills and positive replies start a response clock. The lead is assigned automatically; missing the deadline alerts managers.</p></div><div class="right row">${demoFilter()}</div></div>
  <div class="kpis">
    ${kpiCard('Waiting for a response', fmt(q.open.length), overdue ? `<span style="color:var(--bad-ink)">${overdue} overdue</span>` : 'none overdue', overdue ? '' : 'hero')}
    ${kpiCard('Median first response', fmtMin(st.medianMinutes), st.p90Minutes != null ? `90% answered within ${fmtMin(st.p90Minutes)}` : 'No responses yet')}
    ${kpiCard('Responded within target', pct(st.metRate), `${fmt(st.judged)} deadlines closed or overdue`)}
    ${kpiCard('Response clocks started', fmt(st.total), 'All time')}
  </div>
  <div class="bento" style="margin-top:14px">
    <div class="card span-12"><header><h2>Response queue</h2><span class="sub">Soonest deadline first</span></header>
      ${q.open.length ? `<div class="tbl-wrap"><table><tr><th>Deadline</th><th>Prospect</th><th>What happened</th><th>Owner</th><th>Respond</th></tr>
      ${q.open.map((r) => `<tr><td>${clock(r.due_at)}<div class="tiny muted">target ${fmtMin(r.target_minutes)}</div></td>
        <td><a href="#" data-lead="${r.lead_id}"><b>${esc(r.name)}</b></a> ${demoBadge(r.is_demo)}<div>${clsBadge(r.class)}</div></td>
        <td class="tiny">${esc(r.signal_title)}<div class="muted">${ago(r.started_at)}</div></td><td>${ownerCell(r)}</td>
        <td>${can('rep') ? respondButtons(r.lead_id).replace('style="margin-top:8px"', '') : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty">Nobody is waiting. New inbound requests and replies will appear here with a countdown.</div>'}</div>
    <div class="card span-7"><header><h2>Conversion by response time</h2><span class="sub">Share of leads that reached a meeting</span></header>
      ${withData.length ? hbars(withData.map((b) => ({ label: b.label, value: b.meetingRate ?? 0, n: b.n, won: b.won, winRate: b.winRate })), { max: 100, fmtv: (v) => `${v}%`, tipf: (r) => `${r.label}: ${r.n} leads · ${r.value}% got a meeting · ${r.won} won${r.winRate != null ? ` (${r.winRate}% of closed)` : ''}` }) : '<div class="empty">Needs responded leads</div>'}
      <table style="margin-top:10px"><tr><th>Response time</th><th class="n">Leads</th><th class="n">Got a meeting</th><th class="n">Won</th></tr>${st.buckets.map((b) => `<tr><td>${esc(b.label)}</td><td class="n">${b.n}</td><td class="n">${pct(b.meetingRate)}</td><td class="n">${b.won}</td></tr>`).join('')}</table>
      <p class="tiny muted">Small groups swing a lot — read rates with their lead counts. This compares outcomes; it doesn't prove that speed caused them.</p></div>
    <div class="card span-5"><header><h2>By owner</h2></header><table><tr><th>Owner</th><th class="n">Waiting</th><th class="n">Median</th><th class="n">Within target</th></tr>
      ${st.byOwner.map((o) => `<tr><td>${esc(o.owner)}</td><td class="n">${o.open}</td><td class="n">${fmtMin(o.medianMinutes)}</td><td class="n">${pct(o.metRate)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No data yet</td></tr>'}</table></div>
    <div class="card span-12"><header><h2>Recent responses</h2></header>${q.recent.length ? `<div class="tbl-wrap"><table><tr><th>Prospect</th><th>Request</th><th class="n">Responded in</th><th>How</th><th>By</th><th></th></tr>
      ${q.recent.map((r) => `<tr class="click" data-lead="${r.lead_id}"><td>${esc(r.name)} ${demoBadge(r.is_demo)}</td><td class="tiny">${esc(r.signal_title)}</td><td class="n">${fmtMin(r.response_ms / 60000)}</td><td>${esc(r.response_channel || '')}</td><td class="tiny">${esc(r.responder || '')}</td><td><span class="badge ${r.status === 'met' ? 'ok' : 'err'}">${r.status === 'met' ? 'Within target' : 'Late'}</span></td></tr>`).join('')}</table></div>` : '<div class="empty">No responses logged yet</div>'}</div>
  </div>`;
  bindDemoSeg(() => VIEWS.speed(page));
  bindLeadLinks(page);
  bindRespond(page, () => VIEWS.speed(page));
  $$('[data-assign]', page).forEach((sel) => (sel.onchange = guard(async () => { await post(`/api/sla/${sel.dataset.assign}/assign`, { userId: Number(sel.value) }); toast('Reassigned and notified'); })));
  tickClocks();
};

// ---------- prospects ----------
VIEWS.prospects = async (page) => {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem('sab-views') || '[]'); } catch { /* storage unavailable */ }
  if (!state.prospectQuery) { try { state.prospectQuery = JSON.parse(localStorage.getItem('sab-last-view') || '{}'); } catch { state.prospectQuery = {}; } }
  const q = state.prospectQuery;
  const sel = state.prospectSel ||= new Set();
  const params = new URLSearchParams(Object.entries({ ...q, demo: state.filters.demo, limit: state.prospectLimit || 100 }).filter(([, v]) => v !== '' && v != null)).toString();
  const r = await api(`/api/leads?${params}`);
  const needs = [['', 'Any signal'], ['outdated_website', 'Outdated / weak website'], ['ai_automation', 'May benefit from AI automation'], ['recently_opened', 'Recently opened']];
  const visible = new Set(r.leads.map((l) => l.id));
  for (const id of [...sel]) if (!visible.has(id)) sel.delete(id);
  page.innerHTML = `${demoBanner(r.leads.some((l) => l.is_demo))}
    <div class="page-head"><div><h1>Prospects</h1><p>${fmt(r.total)} matching ${r.center ? `within ${r.center.radius_mi} mi of ${esc(r.center.zip)}` : 'in your database'} · sorted by ${q.sort === 'distance' ? 'distance' : 'score'}</p></div><div class="right row">${demoFilter()}</div></div>
    ${saved.length ? `<div class="chips" style="margin-bottom:10px"><span class="tiny muted">Saved views:</span>${saved.map((v, i) => `<span class="chip ${JSON.stringify(v.query) === JSON.stringify(q) ? 'on' : ''}"><a href="#" data-view="${i}">${esc(v.name)}</a> <a href="#" data-unview="${i}" aria-label="Remove ${esc(v.name)}" title="Remove">×</a></span>`).join('')}</div>` : ''}
    <div class="card" style="margin-bottom:14px"><form id="pf" class="form-grid">
      <label class="f">Search<input type="text" name="q" value="${esc(q.q || '')}" placeholder="Name, city…"></label>
      <label class="f">Industry<select name="industry">${industryOpts(q.industry)}</select></label>
      <label class="f">ZIP code<input type="text" name="zip" value="${esc(q.zip || '')}" placeholder="e.g. 27610" inputmode="numeric"></label>
      <label class="f">Radius<select name="radius">${radiusOpts(q.radius || 25)}</select></label>
      <label class="f">Classification<select name="class"><option value="">All</option><option value="hot,warm" ${q.class === 'hot,warm' ? 'selected' : ''}>Hot + warm</option>${['hot', 'warm', 'cold', 'low'].map((c) => `<option ${q.class === c ? 'selected' : ''} value="${c}">${c}</option>`).join('')}</select></label>
      <label class="f">Signal<select name="need">${needs.map(([v, l]) => `<option value="${v}" ${q.need === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Stage<select name="stage"><option value="">Any stage</option>${state.meta.stages.map((s) => `<option value="${s.key}" ${q.stage === s.key ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
      <label class="f">Owner<select name="owner"><option value="">Anyone</option><option value="me" ${q.owner === 'me' ? 'selected' : ''}>Assigned to me</option></select></label>
      <label class="f">Min score<input type="number" name="minScore" min="0" max="100" value="${esc(q.minScore || '')}"></label>
      <label class="f">Sort<select name="sort"><option value="">Score</option><option value="distance" ${q.sort === 'distance' ? 'selected' : ''}>Distance</option></select></label>
      <div class="row" style="align-self:end;grid-column:1 / -1"><button class="btn primary">Apply</button><button type="button" class="btn ghost" id="pclear">Clear</button><button type="button" class="btn" id="psave">Save view</button>${can('rep') ? '<button type="button" class="btn" id="pdisc" title="Search data providers for new businesses in this area">Discover new here</button>' : ''}</div></form></div>
    <div class="bulkbar card" id="bulkbar" ${sel.size ? '' : 'hidden'}><b id="selcount">${sel.size} selected</b>
      ${can('rep') ? '<button class="btn sm primary" data-bulk="draft">Draft outreach</button><button class="btn sm" data-bulk="stage">Move to stage</button>' : ''}
      ${can('manager') ? '<button class="btn sm" data-bulk="assign">Assign to…</button>' : ''}
      ${can('rep') ? '<button class="btn sm danger" data-bulk="close">Mark closed</button>' : ''}
      <button class="btn sm ghost" id="selclear">Clear selection</button></div>
    <div class="card"><div class="tbl-wrap"><table><tr>${can('rep') ? `<th style="width:30px"><input type="checkbox" id="selall" aria-label="Select all shown" ${r.leads.length && r.leads.every((l) => sel.has(l.id)) ? 'checked' : ''}></th>` : ''}<th>Score</th><th>Business</th><th>Industry</th><th>Location</th><th>Top signals</th><th>Stage</th><th>Next best action</th></tr>
      ${r.leads.map((l) => `<tr class="click" data-lead="${l.id}">${can('rep') ? `<td><input type="checkbox" class="selrow" data-id="${l.id}" aria-label="Select ${esc(l.name)}" ${sel.has(l.id) ? 'checked' : ''}></td>` : ''}<td>${scoreRing(l.score, l.class)}</td><td><b>${esc(l.name)}</b> ${demoBadge(l.is_demo)}${closedBadge(l)}<div>${clsBadge(l.class)}</div></td><td>${esc(l.industry)}</td>
        <td>${esc(l.city || '')} ${esc(l.zip || '')}${l.distance_mi != null ? `<div class="tiny muted">${l.distance_mi} mi</div>` : ''}</td>
        <td class="tiny">${l.signals.map((s) => `<div>${esc(s)}</div>`).join('') || '<span class="muted">—</span>'}</td><td class="tiny">${esc(stageLabel(l.stage))}</td><td class="tiny">${esc(l.next_action || '')}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No prospects match. Try a wider radius or run discovery.</td></tr>'}</table></div>
      ${r.total > r.leads.length ? `<div class="row" style="justify-content:center;margin-top:12px"><span class="tiny muted">Showing ${r.leads.length} of ${fmt(r.total)}</span><button class="btn sm" id="pmore">Show ${Math.min(100, r.total - r.leads.length)} more</button></div>` : ''}</div>`;
  const remember = () => { try { localStorage.setItem('sab-last-view', JSON.stringify(state.prospectQuery)); } catch { /* ignore */ } };
  const rerender = () => VIEWS.prospects(page);
  $('#pf').onsubmit = (e) => { e.preventDefault(); state.prospectQuery = Object.fromEntries(new FormData(e.target)); state.prospectLimit = 100; remember(); rerender(); };
  $('#pclear').onclick = () => { state.prospectQuery = {}; state.prospectLimit = 100; remember(); rerender(); };
  $('#psave').onclick = guard(async () => {
    const v = await formDialog({ title: 'Save this view', intro: 'Saved views are kept in this browser.', fields: [{ name: 'name', label: 'Name', required: true, placeholder: 'e.g. Hot dental leads near HQ' }], ok: 'Save view' });
    if (!v) return;
    const cur = Object.fromEntries(new FormData($('#pf')));
    saved = [...saved.filter((x) => x.name !== v.name), { name: v.name, query: cur }];
    try { localStorage.setItem('sab-views', JSON.stringify(saved)); } catch { return toast('Could not save in this browser'); }
    state.prospectQuery = cur; remember(); toast('View saved'); rerender();
  });
  $$('[data-view]', page).forEach((a) => (a.onclick = (e) => { e.preventDefault(); state.prospectQuery = { ...saved[a.dataset.view].query }; state.prospectLimit = 100; remember(); rerender(); }));
  $$('[data-unview]', page).forEach((a) => (a.onclick = (e) => { e.preventDefault(); saved.splice(Number(a.dataset.unview), 1); try { localStorage.setItem('sab-views', JSON.stringify(saved)); } catch { /* ignore */ } rerender(); }));
  const more = $('#pmore'); if (more) more.onclick = () => { state.prospectLimit = (state.prospectLimit || 100) + 100; rerender(); };
  const updateBar = () => { $('#bulkbar').hidden = !sel.size; $('#selcount').textContent = `${sel.size} selected`; };
  $$('.selrow', page).forEach((c) => {
    c.addEventListener('click', (e) => e.stopPropagation());
    c.onchange = () => { const id = Number(c.dataset.id); if (c.checked) sel.add(id); else sel.delete(id); updateBar(); };
  });
  const all = $('#selall'); if (all) all.onchange = () => { $$('.selrow', page).forEach((c) => { c.checked = all.checked; const id = Number(c.dataset.id); if (all.checked) sel.add(id); else sel.delete(id); }); updateBar(); };
  const sc = $('#selclear'); if (sc) sc.onclick = () => { sel.clear(); rerender(); };
  $$('[data-bulk]', page).forEach((b) => (b.onclick = guard(async () => {
    const action = b.dataset.bulk; const n = sel.size; let params = {};
    if (action === 'draft' && !(await confirmDialog(`Draft outreach for ${n} lead${n === 1 ? '' : 's'}?`, `Personalized drafts go to the approval queue — nothing is sent.${n > 50 ? ' Up to 50 at a time.' : ''}`, 'Create drafts'))) return;
    if (action === 'assign') {
      const team = await api('/api/team');
      const v = await formDialog({ title: `Assign ${n} lead${n === 1 ? '' : 's'}`, fields: [{ name: 'userId', label: 'Assign to', type: 'select', options: team.map((u) => [u.id, `${u.name || u.email} (${u.role})`]) }], ok: 'Assign' });
      if (!v) return; params = { userId: Number(v.userId) };
    }
    if (action === 'stage') {
      const v = await formDialog({ title: `Move ${n} lead${n === 1 ? '' : 's'}`, fields: [{ name: 'stage', label: 'Move to', type: 'select', options: state.meta.stages.map((s) => [s.key, s.label]) }], ok: 'Continue' });
      if (!v) return;
      const extra = await stageParams(v.stage, `${n} lead${n === 1 ? '' : 's'}`);
      if (!extra) return; params = { stage: v.stage, ...extra };
    }
    if (action === 'close') {
      const v = await formDialog({ title: `Mark ${n} business${n === 1 ? '' : 'es'} closed`, intro: 'Outreach to them will be blocked and queued messages cancelled.', fields: [{ name: 'reason', label: 'Why?', placeholder: 'e.g. confirmed closed' }], ok: 'Mark closed', danger: true });
      if (!v) return; params = { reason: v.reason || 'Closed' };
    }
    b.disabled = true;
    const res = await post('/api/leads/bulk', { ids: [...sel], action, params });
    const firstErr = res.results.find((x) => !x.ok);
    toast(`${res.done} done${res.failed ? ` · ${res.failed} skipped${firstErr?.error ? ` (e.g. ${firstErr.error})` : firstErr?.status ? ` (${firstErr.status})` : ''}` : ''}`, 6000);
    sel.clear(); rerender();
  })));
  const disc = $('#pdisc');
  if (disc) disc.onclick = guard(async () => {
    const fd = Object.fromEntries(new FormData($('#pf')));
    if (!fd.zip) return toast('Enter a ZIP code to discover around');
    disc.disabled = true; disc.textContent = 'Discovering…';
    const res = await post('/api/discover', { zip: fd.zip, radius_mi: Number(fd.radius), industries: fd.industry ? [fd.industry] : [], target: 25 });
    toast(`Checked ${res.found} listings: ${res.new} new, ${res.duplicates} already known${res.errors.length ? ` · ${res.errors.join('; ')}` : ''}`, 6000);
    state.prospectQuery = { ...fd }; remember(); rerender();
  });
  bindDemoSeg(rerender);
  bindLeadLinks(page);
};

// ---------- lead drawer ----------
function closeDrawer() { $('#drawer').classList.remove('on'); $('#scrim').classList.remove('on'); }
async function openLead(id) {
  const dr = $('#drawer');
  dr.innerHTML = '<div class="db"><div class="skeleton"></div></div>';
  dr.classList.add('on'); $('#scrim').classList.add('on');
  const d = await api(`/api/leads/${id}`).catch((e) => { toast(e.message); closeDrawer(); });
  if (!d) return;
  const { lead: l, business: b } = d;
  const sb = l.score_breakdown || {};
  const p = b.profile || {};
  const pf = (k, label, render = (v) => esc(v)) => { const f = p[k]; if (!f) return ''; const v = Array.isArray(f.value) ? (f.value.length ? `<ul style="margin:0;padding-left:18px">${f.value.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '—') : f.value == null ? '<span class="muted">Not available from a reliable source</span>' : render(f.value); return `<dt>${label}</dt><dd>${v} ${basisBadge(f.basis)} <span class="tiny muted">${esc(f.source || '')}</span></dd>`; };
  dr.innerHTML = `<div class="dh"><div class="row"><div class="grow"><div class="row"><h1>${esc(b.name)}</h1>${demoBadge(b.is_demo)}${closedBadge(b)}${clsBadge(l.class)}${l.suppressed ? '<span class="badge err">Opted out</span>' : ''}</div>
      <div class="muted tiny" style="margin-top:4px">${esc(b.industryLabel)} · ${esc([b.address, b.city, b.state, b.zip].filter(Boolean).join(', '))}${l.distance_mi != null ? ` · ${l.distance_mi} mi from ${esc(l.ref_label || 'reference')}` : ''}</div></div>
      ${scoreRing(l.score, l.class)}<button class="icon-btn" id="dclose" aria-label="Close">${icon('x')}</button></div>
    <div class="row" style="margin-top:10px">
      <select id="dstage" ${can('rep') ? '' : 'disabled'} aria-label="Pipeline stage">${state.meta.stages.map((s) => `<option value="${s.key}" ${s.key === l.stage ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
      ${l.stage_locked ? '<span class="badge neutral" title="Manually placed; automation will not move it">Manual stage</span>' : ''}
      <span class="tiny muted">Value</span><input type="number" id="dvalue" value="${l.value || 0}" style="width:100px" ${can('rep') ? '' : 'disabled'} aria-label="Opportunity value">
      ${can('rep') ? `<button class="btn sm primary" id="ddraft" ${l.suppressed ? 'disabled' : ''}>Draft outreach</button><button class="btn sm" id="dmeet">Book meeting</button><button class="btn sm" id="denrich">Refresh</button>` : ''}</div></div>
  <div class="db stack">
    ${d.sla && ['open', 'breached'].includes(d.sla.status) ? `<div class="callout ${d.sla.status === 'breached' ? 'err' : 'warn'}"><div class="row"><b>Respond to: ${esc(d.sla.signal_title)}</b>${clock(d.sla.due_at)}</div>
      <div class="tiny muted" style="margin-top:4px">Target ${fmtMin(d.sla.target_minutes)} · owner ${esc(d.sla.owner_name || d.sla.owner_email || 'unassigned')} · started ${ago(d.sla.started_at)}. Sending an approved email or booking a meeting also counts; automatic acknowledgements don't.</div>
      ${can('rep') ? respondButtons(l.id) : ''}</div>`
      : d.sla && ['met', 'missed'].includes(d.sla.status) ? `<div class="tiny muted">⏱ First response ${fmtMin(d.sla.response_ms / 60000)} after the request by ${esc(d.sla.responder || '')} — <span class="badge ${d.sla.status === 'met' ? 'ok' : 'err'}">${d.sla.status === 'met' ? 'within' : 'missed'} ${fmtMin(d.sla.target_minutes)} target</span></div>` : ''}
    <div class="callout"><b>Recommended action:</b> ${esc(sb.recommendedAction?.text || l.next_action || '—')}</div>
    ${sb.gate ? `<div class="callout warn">${esc(sb.gate)}</div>` : ''}
    <section class="card"><header><h2>Why this prospect</h2><span class="sub">Score ${l.score}/100 · raw ${sb.rawScore ?? '—'}</span></header>
      <div class="chips" style="margin-bottom:10px">${(sb.why || []).map((w) => `<span class="chip">${esc(w)}</span>`).join('')}</div>
      ${(sb.factors || []).map((f) => `<div class="factor"><div>${esc(f.label)}</div><div class="track"><div class="fill" style="width:${f.value * 100}%"></div></div><div class="num tiny">${f.points}/${f.weight}</div><div class="why">${esc(f.reason)}</div></div>`).join('')}
      <div class="tiny muted" style="margin-top:8px">Evidence: ${sb.evidence ? `${sb.evidence.verifiedIntent} verified intent · ${sb.evidence.engagement} engagement · ${sb.evidence.triggers} trigger events · ${sb.evidence.inferredNeeds} inferred needs` : '—'} · computed ${ago(sb.computedAt)}</div></section>
    <section class="card"><header><h2>Buying signals</h2><span class="sub">${d.signals.length} with sources</span>${can('rep') ? '<button class="btn sm right" id="daddsig">Add signal</button>' : ''}</header>
      <div id="sigform"></div>
      ${d.signals.map((s) => `<div class="sig">${catBadge(s.category)}<div><b>${esc(s.title)}</b> <span class="tiny muted">· ${Math.round(s.confidence * 100)}% confidence · ${esc(s.verification)}</span><div class="tiny">${esc(s.detail || '')}</div></div>
        <div class="src">Source: ${s.source_url ? `<a href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer">${esc(s.source)}</a>` : esc(s.source)} · observed ${day(s.observed_at)}${s.is_demo ? ' · synthetic' : ''}</div></div>`).join('') || '<div class="empty">No signals yet</div>'}</section>
    <section class="card"><header><h2>Prospect profile</h2><span class="sub">Every field shows its basis</span></header><dl class="kv">
      ${pf('description', 'Description')}${pf('industry', 'Industry')}
      <dt>NAICS</dt><dd>${esc(b.naics || '—')}</dd>
      <dt>Website</dt><dd>${b.website ? `<a href="${esc(b.website)}" target="_blank" rel="noopener noreferrer">${esc(b.domain || b.website)}</a>` : '—'} ${b.phone ? ` · ${esc(b.phone)}` : ''}</dd>
      ${pf('employees', 'Company size')}${pf('revenue', 'Est. revenue')}${pf('yearsInBusiness', 'Years in business')}${pf('digitalPresence', 'Digital maturity')}
      <dt>Technology</dt><dd class="tiny">${b.tech && Object.keys(b.tech).length ? Object.entries(b.tech).filter(([k]) => !['checked'].includes(k)).map(([k, v]) => `${esc(k)}: <b>${esc(String(v))}</b>`).join(' · ') : '—'}</dd>
      ${pf('painPoints', 'Likely pain points')}${pf('recommendedServices', 'Recommended services')}${pf('outreachStrategy', 'Outreach strategy')}
      <dt>Sources</dt><dd class="tiny">${b.sources.map(esc).join(', ')} · ${esc(b.verification)} · updated ${ago(b.last_enriched_at || b.updated_at)}${b.source_primary === 'osm' ? ' · © OpenStreetMap contributors' : ''}</dd></dl></section>
    <section class="card"><header><h2>Data quality</h2><span class="sub">${b.quality.score}/100</span>${can('rep') ? (b.status === 'closed' ? '<button class="btn sm right" id="dreopen">Mark active again</button>' : '<button class="btn sm right danger" id="dclosebiz">Mark business closed</button>') : ''}</header>
      ${b.status === 'closed' ? `<div class="callout err tiny" style="margin-bottom:8px">Marked closed${b.status_reason ? `: ${esc(b.status_reason)}` : ''}. Outreach is blocked.</div>` : ''}
      ${b.quality.parts.map((p) => `<div class="factor"><div>${esc(p.label)}</div><div class="track"><div class="fill" style="width:${(p.points / p.max) * 100}%"></div></div><div class="num tiny">${p.points}/${p.max}</div><div class="why">${esc(p.note || '')}</div></div>`).join('')}
      ${b.quality.issues.includes('possibly_closed') ? '<div class="callout warn tiny" style="margin-top:8px">The website failed to load on the last two checks — this business may have closed. Confirm before contacting.</div>' : ''}</section>
    <section class="card"><header><h2>Contacts</h2><span class="sub">Business contacts from lawful sources only · encrypted at rest</span>${can('rep') ? '<button class="btn sm right" id="daddc">Add</button>' : ''}</header><div id="cform"></div>
      ${d.contacts.map((c) => `<div class="sig"><span class="badge ${c.suppressed ? 'err' : c.is_role_account ? 'neutral' : 'ok'}">${c.suppressed ? 'Suppressed' : c.is_role_account ? 'Business inbox' : 'Decision-maker'}</span><div>${esc(c.name || '—')} ${c.title ? `· ${esc(c.title)}` : ''}<div class="tiny">${esc(c.email || '')} ${esc(c.phone || '')} ${c.email ? verifyBadge(c.verify_status, c.verify_reason) : ''}${c.email && can('rep') ? ` <button class="btn sm ghost" data-verify="${c.id}">Verify now</button>` : ''}</div>${c.verify_reason ? `<div class="tiny muted">${esc(c.verify_reason)}${c.verified_at ? ` · checked ${ago(c.verified_at)}` : ''}</div>` : ''}</div><div class="src">Source: ${esc(c.source)} · ${esc(c.basis)}</div></div>`).join('') || `<div class="empty">No contacts${b.public_email ? ' (public business email will be used for outreach)' : ''}</div>`}</section>
    <section class="card"><header><h2>Outreach</h2></header>${d.outreach.map(outreachCard).join('') || '<div class="empty">No outreach yet</div>'}</section>
    <section class="card"><header><h2>Tasks</h2>${can('rep') ? '<button class="btn sm right" id="dtask">Add task</button>' : ''}</header>${d.tasks.map((t) => `<div class="row tiny" style="padding:4px 0">${t.done_at ? '✅' : '⬜'} ${esc(t.title)} <span class="muted">due ${day(t.due_at)}</span>${!t.done_at && can('rep') ? `<button class="btn sm ghost" data-done="${t.id}">Done</button>` : ''}</div>`).join('') || '<div class="empty">No tasks</div>'}</section>
    <section class="card"><header><h2>Activity timeline</h2></header><div class="feed" style="max-height:none">${d.activities.map((a) => `<div class="it ${a.type}"><span class="pip"></span><div>${esc(a.detail || a.type)}<div class="tiny muted">${esc(a.actor || '')} · ${new Date(a.at).toLocaleString()}</div></div></div>`).join('')}</div></section>
  </div>`;
  $('#dclose').onclick = closeDrawer;
  $$('[data-verify]', dr).forEach((bt) => (bt.onclick = guard(async () => { bt.disabled = true; const r = await post(`/api/contacts/${bt.dataset.verify}/verify`); toast(`${VERIFY[r.status][1]}: ${r.reason}`, 5000); openLead(id); })));
  const cbz = $('#dclosebiz'); if (cbz) cbz.onclick = guard(async () => { const v = await formDialog({ title: 'Mark business closed', intro: 'Outreach to it will be blocked and queued messages cancelled.', fields: [{ name: 'reason', label: 'Why do you believe it closed?', placeholder: 'e.g. website gone, phone disconnected' }], ok: 'Mark closed', danger: true }); if (v === null) return; const r = v.reason; await post(`/api/businesses/${b.id}/close`, { reason: r || 'Closed' }); toast('Marked closed — outreach blocked'); openLead(id); refreshBehind(); });
  const rob = $('#dreopen'); if (rob) rob.onclick = guard(async () => { await post(`/api/businesses/${b.id}/reopen`); toast('Marked active'); openLead(id); });
  const reopen = () => openLead(id);
  const st = $('#dstage');
  st.onchange = guard(async () => {
    const stage = st.value; let lost = {}, value;
    if (stage === 'lost') { lost = await askLostReason(b.name); if (!lost) { st.value = l.stage; return; } }
    if (stage === 'won') { value = await askDealValue(l.value); if (value === null) { st.value = l.stage; return; } }
    await post(`/api/leads/${id}/stage`, { stage, ...lost, value: value ? Number(value) : undefined }); toast(`Moved to ${stageLabel(stage)}`); reopen(); refreshBehind();
  });
  bindRespond(dr, () => { reopen(); refreshBehind(); });
  tickClocks();
  const dv = $('#dvalue'); if (dv) dv.onchange = guard(async () => { await api(`/api/leads/${id}`, { method: 'PATCH', body: { value: Number(dv.value) } }); toast('Value saved'); });
  const dd = $('#ddraft'); if (dd) dd.onclick = guard(async () => { dd.disabled = true; dd.textContent = 'Drafting…'; await post(`/api/leads/${id}/outreach`, {}); toast('Draft added to the approval queue'); reopen(); });
  const dm = $('#dmeet'); if (dm) dm.onclick = guard(async () => { const at = await askMeeting(); if (!at) return; await post(`/api/leads/${id}/meeting`, { at }); toast('Meeting booked'); reopen(); refreshBehind(); });
  const de = $('#denrich'); if (de) de.onclick = guard(async () => { de.disabled = true; await post(`/api/leads/${id}/enrich`); toast('Re-enriched and re-scored'); reopen(); });
  const dt = $('#dtask'); if (dt) dt.onclick = guard(async () => { const v = await formDialog({ title: 'Add a task', fields: [{ name: 'title', label: 'Task', required: true, placeholder: 'e.g. Send pricing' }, { name: 'due', label: 'Due', type: 'datetime-local', value: localDateTime(Date.now() + 864e5), required: true }], ok: 'Add task' }); if (!v) return; await post(`/api/leads/${id}/tasks`, { title: v.title, due_at: new Date(v.due).toISOString() }); reopen(); });
  $$('[data-done]', dr).forEach((b) => (b.onclick = guard(async () => { await post(`/api/tasks/${b.dataset.done}/done`); reopen(); })));
  const as = $('#daddsig'); if (as) as.onclick = () => {
    $('#sigform').innerHTML = `<form class="form-grid" id="sf" style="margin-bottom:12px"><label class="f">Type<select name="type">${Object.entries(state.meta.signalTypes).map(([k, v]) => `<option value="${k}">${esc(v.label)} (${esc(state.meta.signalCategories[v.category])})</option>`).join('')}</select></label>
      <label class="f">Title<input type="text" name="title" required></label><label class="f">Detail<input type="text" name="detail"></label><label class="f">Source (required)<input type="text" name="source" required placeholder="e.g. Indeed job post"></label><label class="f">Source URL<input type="text" name="sourceUrl"></label><label class="f">Observed<input type="datetime-local" name="observedAt"></label><div class="row" style="align-self:end"><button class="btn primary sm">Save signal</button></div></form>`;
    $('#sf').onsubmit = guard(async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); if (f.observedAt) f.observedAt = new Date(f.observedAt).toISOString(); else delete f.observedAt; await post(`/api/leads/${id}/signals`, f); toast('Signal recorded; score updated'); reopen(); });
  };
  const ac = $('#daddc'); if (ac) ac.onclick = () => {
    $('#cform').innerHTML = `<form class="form-grid" id="cf" style="margin-bottom:12px"><label class="f">Name<input type="text" name="name"></label><label class="f">Title<input type="text" name="title"></label><label class="f">Business email<input type="email" name="email"></label><label class="f">Phone<input type="text" name="phone"></label><label class="f">Source (required)<input type="text" name="source" required placeholder="e.g. company website team page"></label><div class="row" style="align-self:end"><button class="btn primary sm">Save contact</button></div></form>`;
    $('#cf').onsubmit = guard(async (e) => { e.preventDefault(); await post(`/api/leads/${id}/contacts`, Object.fromEntries(new FormData(e.target))); toast('Contact saved'); reopen(); });
  };
  bindOutreachActions(dr, reopen);
}
function refreshBehind() { if (['pipeline', 'dashboard', 'outreach'].includes(state.route)) route(); }

// ---------- outreach ----------
function outreachCard(o) {
  const c = o.compliance || {};
  const editable = ['pending_approval', 'blocked'].includes(o.status) && can('rep');
  return `<div class="card" style="margin-bottom:10px;box-shadow:none" data-o="${o.id}">
    <div class="row"><b>${esc(o.business)}</b>${demoBadge(o.is_demo)}<span class="badge ${o.status === 'sent' ? 'ok' : o.status === 'blocked' || o.status === 'rejected' ? 'err' : 'neutral'}">${esc(o.status.replace('_', ' '))}</span>
      <span class="tiny muted">${o.step === 0 ? 'Instant acknowledgement' : `Step ${o.step}`}${o.variant ? ` · variant ${esc(o.variant)}` : ''} · ${esc(o.generator || '')} · to ${esc(o.contact_name || '')} ${esc(o.to || 'no contact')}</span>
      ${deliveryBadge(o)}${o.response ? `<span class="badge ${o.response === 'positive' ? 'ok' : o.response === 'negative' || o.response === 'unsubscribe' ? 'err' : 'neutral'}">reply: ${esc(o.response)}</span>` : ''}<a class="right tiny" href="#" data-lead="${o.lead_id}">Open prospect</a></div>
    ${c.blockers?.length ? `<div class="callout err tiny" style="margin-top:8px"><b>Blocked:</b> ${c.blockers.map(esc).join(' ')}</div>` : ''}
    ${c.warnings?.length ? `<div class="callout warn tiny" style="margin-top:8px">${c.warnings.map(esc).join(' ')}</div>` : ''}
    ${editable ? `<input type="text" class="o-subj" value="${esc(o.subject)}" style="width:100%;margin-top:8px" aria-label="Subject"><textarea class="o-body" rows="9" style="margin-top:6px" aria-label="Body">${esc(o.body)}</textarea>`
      : `<div style="margin-top:8px"><b>${esc(o.subject)}</b></div><div class="mail" style="margin-top:6px">${esc(o.body)}</div>`}
    ${o.personalization?.length ? `<div class="chips" style="margin-top:6px">${o.personalization.map((p) => `<span class="chip">${esc(p)}</span>`).join('')}</div>` : ''}
    ${o.response_text ? `<div class="mail tiny" style="margin-top:6px">↩ ${esc(o.response_text)}</div>` : ''}
    <div class="row" style="margin-top:8px">
      ${editable ? '<button class="btn sm" data-act="save">Save edits</button>' : ''}
      ${o.status === 'pending_approval' && can('manager') ? '<button class="btn sm primary" data-act="approve">Approve & send</button>' : ''}
      ${o.status === 'pending_approval' && !can('manager') ? '<span class="tiny muted">Waiting for a manager to approve</span>' : ''}
      ${['pending_approval', 'blocked'].includes(o.status) && can('rep') ? '<button class="btn sm danger" data-act="reject">Reject</button>' : ''}
      ${o.status === 'blocked' && can('rep') ? '<button class="btn sm" data-act="recheck">Re-check</button>' : ''}
      ${o.status === 'approved' && can('rep') ? '<button class="btn sm primary" data-act="sent">Mark as sent</button><span class="tiny muted">Manual send mode: send from your mailbox, then mark sent.</span>' : ''}
      ${o.status === 'sent' && !o.response && can('rep') ? '<button class="btn sm" data-act="reply">Log reply</button>' : ''}
    </div></div>`;
}
function bindOutreachActions(root, after) {
  $$('[data-o]', root).forEach((card) => {
    const id = card.dataset.o;
    $$('[data-act]', card).forEach((b) => (b.onclick = guard(async () => {
      const act = b.dataset.act;
      if (act === 'save') { await api(`/api/outreach/${id}`, { method: 'PATCH', body: { subject: $('.o-subj', card).value, body: $('.o-body', card).value } }); toast('Saved; compliance re-checked'); }
      if (act === 'approve') { if (!(await confirmDialog('Approve this message?', 'It is sent (or queued for you to send manually) only after you confirm.', 'Approve'))) return; const o = await post(`/api/outreach/${id}/approve`); toast(o.is_demo ? 'Approved — demo record, send simulated' : o.status === 'sent' ? 'Sent' : 'Approved — send it from your mailbox, then mark sent'); }
      if (act === 'reject') { const v = await formDialog({ title: 'Reject draft', fields: [{ name: 'reason', label: 'Reason (optional)', placeholder: 'e.g. wrong angle for this business' }], ok: 'Reject', danger: true }); if (!v) return; await post(`/api/outreach/${id}/reject`, { reason: v.reason || '' }); toast('Rejected'); }
      if (act === 'recheck') { await post(`/api/outreach/${id}/recheck`); }
      if (act === 'sent') { await post(`/api/outreach/${id}/sent`); toast('Marked as sent'); }
      if (act === 'reply') { const v = await formDialog({ title: 'Log their reply', intro: 'Paste the reply — it is sorted automatically (interested, not interested, unsubscribe…).', fields: [{ name: 'text', label: 'Reply text', type: 'textarea', rows: 6, required: true }], ok: 'Log reply' }); if (!v) return; const t = v.text; const r = await post(`/api/outreach/${id}/response`, { text: t }); toast(`Reply classified: ${r.classification}`); }
      after();
    })));
  });
  bindLeadLinks(root);
}
VIEWS.outreach = async (page) => {
  const tab = state.outreachTab ||= 'pending_approval';
  const [dlv, rows, ab, sup, camps] = await Promise.all([api('/api/deliverability'),api(`/api/outreach${tab === 'all' ? '' : `?status=${tab}`}`), api('/api/ab'), api('/api/suppression'), api('/api/campaigns')]);
  const tabs = [['pending_approval', 'Needs approval'], ['blocked', 'Blocked'], ['approved', 'Approved — to send'], ['sent', 'Sent'], ['all', 'All']];
  page.innerHTML = `${pausedBanner(dlv.paused)}<div class="page-head"><div><h1>Outreach & nurturing</h1><p>AI drafts personalized messages; humans approve. Suppression, frequency caps and CAN-SPAM checks run before anything is sent.</p></div>
    ${can('rep') ? '<div class="right row"><button class="btn" id="runout">Draft for top qualified</button><button class="btn" id="runfu">Run follow-ups</button></div>' : ''}</div>
    <div class="bento"><div class="span-8"><div class="seg" style="margin-bottom:12px">${tabs.map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="olist">${rows.map(outreachCard).join('') || '<div class="card empty">Nothing here</div>'}</div></div>
    <div class="span-4 stack">
      <div class="card"><header><h2>A/B tests</h2></header>${ab.map((c) => `<div style="margin-bottom:12px"><b>${esc(c.campaign)}</b><table><tr><th>Variant</th><th class="n">Sent</th><th class="n">Reply</th><th class="n">Meeting</th></tr>${c.variants.map((v) => `<tr><td>${esc(v.variant)}</td><td class="n">${v.sent}</td><td class="n">${Math.round(v.replyRate * 100)}%</td><td class="n">${Math.round(v.meetingRate * 100)}%</td></tr>`).join('')}</table><div class="tiny muted">${esc(c.verdict || '')}</div></div>`).join('') || '<div class="empty">No variant sends yet</div>'}</div>
      <div class="card"><header><h2>Campaigns</h2></header>${camps.map((c) => `<div class="tiny" style="padding:4px 0"><b>${esc(c.name)}</b> ${demoBadge(c.is_demo)} · ${c.steps.length} steps · ${c.variants.length ? `A/B: ${c.variants.map((v) => esc(v.cta)).join(' / ')}` : 'no variants'}</div>`).join('') || '<div class="empty">No campaigns</div>'}
        ${can('manager') ? `<details style="margin-top:8px"><summary class="tiny">New campaign</summary><form id="campf" class="stack" style="margin-top:8px"><input type="text" name="name" placeholder="Campaign name" required><input type="text" name="offer" placeholder="Offer"><input type="text" name="a" placeholder="Variant A call to action"><input type="text" name="b" placeholder="Variant B call to action"><button class="btn sm primary">Create</button></form></details>` : ''}</div>
      <div class="card"><header><h2>Suppression list</h2><span class="sub">${sup.count} entries · stored as keyed hashes</span></header>
        ${can('rep') ? '<form id="supf" class="row"><input type="email" name="email" placeholder="email@business.com" required class="grow"><button class="btn sm">Suppress</button></form>' : ''}
        <div class="tiny" style="margin-top:8px">${sup.recent.slice(0, 8).map((s) => `<div>${esc(s.ref)}… · ${esc(s.reason)} · ${ago(s.created_at)}</div>`).join('')}</div>
        ${can('manager') ? '<details style="margin-top:8px"><summary class="tiny">Erasure request (delete contact data)</summary><form id="forgetf" class="row" style="margin-top:6px"><input type="email" name="email" required class="grow"><button class="btn sm danger">Erase & suppress</button></form></details>' : ''}</div>
    </div></div>`;
  $$('[data-t]', page).forEach((b) => (b.onclick = () => { state.outreachTab = b.dataset.t; VIEWS.outreach(page); }));
  bindOutreachActions(page, () => VIEWS.outreach(page));
  const ro = $('#runout'); if (ro) ro.onclick = guard(async () => { ro.disabled = true; const r = await post('/api/agents/outreach/run', { limit: 5 }); toast(`${r.items} drafts added for approval`); state.outreachTab = 'pending_approval'; VIEWS.outreach(page); });
  const rf = $('#runfu'); if (rf) rf.onclick = guard(async () => { const r = await post('/api/agents/follow_up/run'); toast(`${r.followUpsDrafted} follow-ups drafted · ${r.stalled} stalled deals flagged`); VIEWS.outreach(page); });
  const sf = $('#supf'); if (sf) sf.onsubmit = guard(async (e) => { e.preventDefault(); await post('/api/suppression', Object.fromEntries(new FormData(sf))); toast('Suppressed'); VIEWS.outreach(page); });
  const ff = $('#forgetf'); if (ff) ff.onsubmit = guard(async (e) => { e.preventDefault(); if (!(await confirmDialog('Erase contact data?', 'Permanently delete stored contact data for this email and suppress it. This cannot be undone.', 'Erase', true))) return; const r = await post('/api/privacy/forget', Object.fromEntries(new FormData(ff))); toast(`Deleted ${r.deletedContacts} contact record(s)`); VIEWS.outreach(page); });
  const cf = $('#campf'); if (cf) cf.onsubmit = guard(async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(cf)); await post('/api/campaigns', { name: f.name, offer: f.offer, variants: [f.a, f.b].filter(Boolean).map((cta) => ({ cta })) }); toast('Campaign created'); VIEWS.outreach(page); });
};

// ---------- pipeline ----------
VIEWS.pipeline = async (page) => {
  const d = await api(`/api/pipeline?demo=${state.filters.demo === 'exclude' ? 'exclude' : ''}`);
  page.innerHTML = `${demoBanner(d.columns.some((c) => c.items.some((i) => i.is_demo)))}
    <div class="page-head"><div><h1>Sales pipeline</h1><p>Drag cards between stages, or use <b>Move to…</b> on a card (works on phones). Verified events move leads automatically; manual moves pin a lead until you clear it.</p></div>
      <div class="right row"><div class="card kpi" style="padding:8px 14px"><div class="label">Open pipeline</div><div class="value" style="font-size:18px">${money(d.forecast.openValue)}</div></div>
      <div class="card kpi" style="padding:8px 14px"><div class="label">Weighted forecast</div><div class="value" style="font-size:18px">${money(d.forecast.weightedValue)}</div></div>${demoFilter()}</div></div>
    <div class="kanban">${d.columns.map((c) => `<div class="col" data-stage="${c.key}"><header><b class="tiny">${esc(c.label)}</b><span class="cnt">${c.count}</span><span class="val">${c.value ? money(c.value) : ''}</span></header>
      <div class="cards">${c.items.map((i) => `<div class="kcard ${i.stalled ? 'stalled' : ''}" draggable="${can('rep')}" data-id="${i.id}" data-lead="${i.id}">
        <div class="row"><div class="nm grow">${esc(i.name)}</div>${scoreRing(i.score, i.class)}</div>
        <div class="row" style="margin:4px 0">${clsBadge(i.class)}${demoBadge(i.is_demo)}${i.sla_due ? clock(i.sla_due) : ''}${i.stalled ? '<span class="badge" style="color:var(--warn-ink)">⚠ Stalled</span>' : ''}${i.stage_locked ? '<span class="badge neutral">📌</span>' : ''}</div>
        <div class="meta">${esc(i.industry)} · ${esc(i.city || i.zip || '')}${i.value ? ` · ${money(i.value)}` : ''}</div><div class="meta" style="margin-top:4px">${esc((i.next_action || '').slice(0, 90))}</div>${can('rep') ? `<button class="btn sm ghost kmove" data-move="${i.id}" data-name="${esc(i.name)}" data-stage="${i.stage}" data-value="${i.value || ''}">Move to…</button>` : ''}</div>`).join('')}
        ${c.count > c.items.length ? `<div class="tiny muted" style="text-align:center">+${c.count - c.items.length} more · use Prospects filter</div>` : ''}</div></div>`).join('')}</div>`;
  bindDemoSeg(() => VIEWS.pipeline(page));
  let dragId = null;
  $$('.kcard', page).forEach((k) => {
    k.addEventListener('dragstart', (e) => { dragId = k.dataset.id; k.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    k.addEventListener('dragend', () => k.classList.remove('dragging'));
    k.addEventListener('click', () => openLead(k.dataset.id));
  });
  $$('.kmove', page).forEach((b) => {
    b.addEventListener('click', guard(async (e) => {
      e.stopPropagation();
      const v = await formDialog({ title: `Move ${b.dataset.name}`, fields: [{ name: 'stage', label: 'Move to', type: 'select', value: b.dataset.stage, options: state.meta.stages.map((x) => [x.key, x.label]) }], ok: 'Continue' });
      if (!v || v.stage === b.dataset.stage) return;
      const extra = await stageParams(v.stage, b.dataset.name, Number(b.dataset.value) || undefined);
      if (!extra) return;
      await post(`/api/leads/${b.dataset.move}/stage`, { stage: v.stage, ...extra });
      toast(`Moved to ${stageLabel(v.stage)}`); VIEWS.pipeline(page);
    }));
  });
  $$('.col', page).forEach((col) => {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drop'); });
    col.addEventListener('dragleave', () => col.classList.remove('drop'));
    col.addEventListener('drop', guard(async (e) => {
      e.preventDefault(); col.classList.remove('drop');
      if (!dragId) return;
      const stage = col.dataset.stage; let lost = {}, value;
      if (stage === 'lost') { lost = await askLostReason($(`.kcard[data-id="${dragId}"] .nm`, page)?.textContent || 'this deal'); if (!lost) return; }
      if (stage === 'won') { value = await askDealValue(); if (value === null) return; }
      await post(`/api/leads/${dragId}/stage`, { stage, ...lost, value: value ? Number(value) : undefined });
      toast(`Moved to ${stageLabel(stage)}`); VIEWS.pipeline(page);
    }));
  });
};

// ---------- geo intelligence ----------
// The map library (~170 KB) is only loaded when the map page is opened.
let leafletLoading;
function loadLeaflet() {
  if (window.L?.heatLayer) return Promise.resolve();
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.appendChild(css);
  const script = (src) => new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s); });
  return (leafletLoading ||= script('/vendor/leaflet/leaflet.js').then(() => script('/vendor/leaflet.heat/leaflet-heat.js')));
}
VIEWS.map = async (page) => {
  const f = state.filters;
  const g = await api(`/api/geo?${new URLSearchParams(Object.entries({ demo: f.demo, industry: f.mapIndustry || '' }).filter(([, v]) => v))}`);
  page.innerHTML = `${demoBanner(g.includesDemo)}
    <div class="page-head"><div><h1>Geographic intelligence</h1><p>Lead density, opportunity clusters, territory performance and underserved ZIPs.</p></div>
      <div class="right row"><select id="mind" aria-label="Industry shown on the map">${industryOpts(f.mapIndustry)}</select><div class="seg" id="mlayer"><button data-l="points" class="on">Leads</button><button data-l="heat">Density heatmap</button><button data-l="clusters">Opportunity clusters</button></div>${demoFilter()}</div></div>
    <div class="bento"><div class="card span-8" style="padding:8px;align-self:start"><div id="map" role="application" aria-label="Lead map"></div>
      <div class="map-legend" style="padding:8px 6px 2px">${['hot', 'warm', 'cold', 'low'].map((c) => `<span><i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--${c});margin-right:5px"></i>${c}</span>`).join('')}<span class="right">Map data © OpenStreetMap contributors</span></div></div>
    <div class="span-4 stack">
      <div class="card"><header><h2>Underserved markets</h2></header>${g.underserved.map((u) => `<div style="padding:6px 0;border-bottom:1px solid var(--border)"><div class="row"><b>ZIP ${esc(u.zip)}</b><span class="badge neutral right">opportunity ${u.opportunity}</span></div><div class="tiny muted">${esc(u.why)}</div></div>`).join('') || '<div class="empty">Need ≥5 businesses per ZIP</div>'}
        <p class="tiny muted">Competitor counts: ${esc(g.competitorBasis)} Population density: ${g.populationData ? 'loaded' : 'not loaded — add Census ACS data (see docs) to weight by population.'}</p></div>
      <div class="card"><header><h2>High-opportunity clusters</h2></header>${g.clusters.map((c, i) => `<div class="row tiny" style="padding:4px 0"><b>#${i + 1}</b> ${c.count} leads near ${esc(c.nearZip || `${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`)}<span class="right muted">Σ score ${c.weight}</span></div>`).join('') || '<div class="empty">No clusters yet</div>'}</div>
    </div>
    <div class="card span-6"><header><h2>Territory performance</h2></header><div class="tbl-wrap"><table><tr><th>Territory</th><th class="n">Leads</th><th class="n">Hot+warm</th><th class="n">Won</th><th class="n">Conv.</th><th class="n">Revenue</th></tr>
      ${g.territories.map((t) => `<tr><td>${esc(t.name)}<div class="tiny muted">${esc(t.type)} · last run ${ago(t.last_run_at)}</div></td><td class="n">${t.leads}</td><td class="n">${t.warmHot || 0}</td><td class="n">${t.won || 0}</td><td class="n">${pct(t.conversionRate)}</td><td class="n">${money(t.revenue)}</td></tr>`).join('')}</table></div></div>
    <div class="card span-6"><header><h2>ZIP code performance</h2></header><div class="tbl-wrap" style="max-height:340px"><table><tr><th>ZIP</th><th class="n">Businesses</th><th class="n">Avg score</th><th class="n">Qualified+</th><th class="n">Coverage</th><th class="n">Conv.</th><th class="n">Weak digital</th></tr>
      ${g.zipStats.map((z) => `<tr><td>${esc(z.zip)}</td><td class="n">${z.businesses}</td><td class="n">${z.avgScore}</td><td class="n">${z.qualifiedPlus}</td><td class="n">${pct(z.coverage)}</td><td class="n">${pct(z.conversionRate)}</td><td class="n">${pct(z.lowDigitalShare)}</td></tr>`).join('')}</table></div></div></div>`;
  bindDemoSeg(() => VIEWS.map(page));
  $('#mind').onchange = (e) => { f.mapIndustry = e.target.value; VIEWS.map(page); };
  try { await loadLeaflet(); } catch { leafletLoading = null; }
  if (!window.L) { $('#map').innerHTML = '<div class="empty">Map library failed to load.</div>'; return; }
  const css = getComputedStyle(document.documentElement);
  const color = (c) => css.getPropertyValue(`--${c}`).trim();
  const map = L.map('map', { scrollWheelZoom: false });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const pts = g.points.filter((p) => p.lat != null);
  const points = L.layerGroup(pts.map((p) => L.circleMarker([p.lat, p.lng], { radius: 5 + p.score / 25, color: color('surface'), weight: 1.5, fillColor: color(p.class), fillOpacity: 0.85 })
    .bindTooltip(`<b>${esc(p.name)}</b>${p.is_demo ? ' (demo)' : ''}<br>${p.class} · ${p.score} · ${esc(stageLabel(p.stage))}`).on('click', () => openLead(p.id))));
  const heat = L.heatLayer ? L.heatLayer(pts.map((p) => [p.lat, p.lng, 0.3 + p.score / 140]), { radius: 26, blur: 20, minOpacity: 0.25 }) : L.layerGroup();
  const clusters = L.layerGroup(g.clusters.map((c, i) => L.circle([c.lat, c.lng], { radius: 1200 + c.count * 80, color: color('accent'), weight: 2, fillOpacity: 0.12 }).bindTooltip(`Cluster #${i + 1}: ${c.count} leads, Σ score ${c.weight}`)));
  const terr = L.layerGroup(g.territories.filter((t) => t.center_lat && t.radius_mi).map((t) => L.circle([t.center_lat, t.center_lng], { radius: t.radius_mi * 1609, color: color('text-3'), weight: 1, dashArray: '4 4', fill: false }).bindTooltip(t.name)));
  terr.addTo(map); points.addTo(map);
  const layers = { points, heat, clusters };
  $$('#mlayer button').forEach((b) => (b.onclick = () => { $$('#mlayer button').forEach((x) => x.classList.toggle('on', x === b)); Object.values(layers).forEach((l) => map.removeLayer(l)); layers[b.dataset.l].addTo(map); if (b.dataset.l !== 'points') points.addTo(map).eachLayer((m) => m.setStyle({ fillOpacity: 0.35 })); }));
  if (pts.length) map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng])).pad(0.05)); else map.setView([35.78, -78.64], 10);
};

// ---------- territories & ICPs ----------
VIEWS.targeting = async (page) => {
  const [ts, icps] = await Promise.all([api('/api/territories'), api('/api/icps')]);
  const needTypes = Object.entries(state.meta.signalTypes).filter(([, v]) => ['inferred_need', 'trigger_event'].includes(v.category));
  page.innerHTML = `<div class="page-head"><div><h1>Territories & Ideal Customer Profiles</h1><p>Saved territories are searched automatically on the discovery schedule.</p></div></div>
  <div class="bento">
    <div class="card span-7"><header><h2>Territories</h2></header><div class="tbl-wrap"><table><tr><th>Name</th><th>Type</th><th>Area</th><th class="n">Daily target</th><th>Auto</th><th>Last run</th><th></th></tr>
      ${ts.map((t) => `<tr><td><b>${esc(t.name)}</b></td><td>${esc(t.type)}</td><td class="tiny">${t.type === 'radius' ? `${t.radius_mi} mi around ${esc(t.zips[0] || `${t.center_lat?.toFixed(3)}, ${t.center_lng?.toFixed(3)}`)}` : t.type === 'zip_list' ? esc(t.zips.join(', ')) : t.type === 'polygon' ? `${t.polygon?.length} points` : esc(t.city || t.county || t.state || '')}${t.industries.length ? `<br>${t.industries.length} industries` : ''}</td>
        <td class="n">${t.daily_target}</td><td>${t.auto_discover ? 'Yes' : 'No'}</td><td>${ago(t.last_run_at)}</td><td class="row">${can('rep') ? `<button class="btn sm" data-run="${t.id}">Discover now</button>` : ''}${can('manager') ? `<button class="btn sm ghost danger" data-del="${t.id}">Delete</button>` : ''}</td></tr>`).join('')}</table></div>
      ${can('manager') ? `<details style="margin-top:12px"><summary><b>New territory</b></summary><form id="tf" class="form-grid" style="margin-top:10px">
        <label class="f">Name<input type="text" name="name" required></label>
        <label class="f">Type<select name="type"><option value="radius">ZIP + radius</option><option value="zip_list">Multiple ZIPs</option><option value="city">City (ZIP + radius + city name)</option><option value="county">County</option><option value="state">State</option><option value="polygon">Custom polygon (district)</option></select></label>
        <label class="f">Center ZIP<input type="text" name="zip" placeholder="27610"></label>
        <label class="f">Radius<select name="radius_mi">${radiusOpts(15)}</select></label>
        <label class="f">ZIP list (comma-separated)<input type="text" name="zips" placeholder="27511, 27513"></label>
        <label class="f">City / county / state name<input type="text" name="place"></label>
        <label class="f">Polygon [[lng,lat],…]<input type="text" name="polygon" placeholder="[[-78.66,35.76],…]"></label>
        <label class="f">Daily target<input type="number" name="daily_target" value="25" min="1" max="500"></label>
        <label class="f">Industries<select name="industries" multiple size="4">${state.meta.industries.map((i) => `<option value="${i.key}">${esc(i.label)}</option>`).join('')}</select></label>
        <div class="row" style="align-self:end"><button class="btn primary">Save territory</button></div></form></details>` : ''}</div>
    <div class="card span-5"><header><h2>Quick discovery</h2></header><p class="tiny muted">Searches the enabled providers (${state.meta.providers.filter((p) => p.enabled && p.configured).map((p) => esc(p.label)).join(', ') || 'none configured'}) without saving a territory.</p>
      <form id="qd" class="form-grid"><label class="f">ZIP<input type="text" name="zip" required placeholder="27610"></label><label class="f">Radius<select name="radius_mi">${radiusOpts(25)}</select></label><label class="f">Industry<select name="industry">${industryOpts()}</select></label><label class="f">Target<input type="number" name="target" value="25" min="1" max="100"></label><div class="row" style="align-self:end"><button class="btn primary" ${can('rep') ? '' : 'disabled'}>Discover</button></div></form><div id="qdres" class="tiny" style="margin-top:8px"></div>
      <h3 style="margin-top:16px">Data providers</h3>${state.meta.providers.map((p) => `<div class="row tiny" style="padding:3px 0"><span class="badge ${p.configured ? 'ok' : 'neutral'}">${p.configured ? 'ready' : 'not configured'}</span>${esc(p.label)}${p.enabled ? '' : ' <span class="muted">(disabled in settings)</span>'}</div>`).join('')}
      ${can('manager') ? '<button class="btn sm" id="ptest" style="margin-top:8px">Test connections</button><div id="ptestres" class="tiny" style="margin-top:6px"></div>' : ''}</div>
    <div class="card span-12"><header><h2>Ideal Customer Profiles</h2><span class="sub">Industry is required; size, age, distance and needs add fit</span></header>
      <div class="tbl-wrap"><table><tr><th>ICP</th><th>Industries</th><th>Size</th><th>Years</th><th>Max distance</th><th>Needs it solves</th><th class="n">Deal value</th><th></th></tr>
      ${icps.map((i) => `<tr><td><b>${esc(i.name)}</b><div class="tiny muted">${esc(i.product || '')}</div></td><td class="tiny">${i.industries.map((k) => esc(state.meta.industries.find((x) => x.key === k)?.label || k)).join(', ')}</td><td>${i.min_employees ?? 0}–${i.max_employees ?? '∞'}</td><td>${i.min_years ?? 0}–${i.max_years ?? '∞'}</td><td>${i.max_distance_mi ? `${i.max_distance_mi} mi` : '—'}</td><td class="tiny">${i.needs.map((n) => esc(state.meta.signalTypes[n]?.label || n)).join(', ')}</td><td class="n">${money(i.deal_value)}</td><td>${can('manager') ? `<button class="btn sm" data-editicp="${i.id}">Edit</button><button class="btn sm ghost danger" data-delicp="${i.id}">Delete</button>` : ''}</td></tr>`).join('')}</table></div>
      ${can('manager') ? `<details id="icpdetails" style="margin-top:12px"><summary><b id="icptitle">New ICP</b></summary><p class="tiny muted">Tip: hold Ctrl (Cmd on a Mac) to pick several industries or needs.</p><form id="icpf" class="form-grid" style="margin-top:10px"><input type="hidden" name="id">
        <label class="f">Name<input type="text" name="name" required></label><label class="f">Product / service<input type="text" name="product"></label>
        <label class="f">Industries<select name="industries" multiple size="5" required>${state.meta.industries.map((i) => `<option value="${i.key}">${esc(i.label)}</option>`).join('')}</select></label>
        <label class="f">Needs it solves<select name="needs" multiple size="5">${needTypes.map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
        <label class="f">Min employees<input type="number" name="min_employees"></label><label class="f">Max employees<input type="number" name="max_employees"></label>
        <label class="f">Min years in business<input type="number" name="min_years"></label><label class="f">Max years in business<input type="number" name="max_years"></label>
        <label class="f">Max distance (mi)<select name="max_distance_mi"><option value="">Any</option>${radiusOpts(25)}</select></label><label class="f">Typical deal value ($)<input type="number" name="deal_value"></label>
        <div class="row" style="align-self:end"><button class="btn primary" id="icpsave">Save ICP</button><button type="button" class="btn ghost" id="icpnew" hidden>Cancel edit</button></div></form></details>` : ''}</div>
  </div>`;
  $$('[data-run]', page).forEach((b) => (b.onclick = guard(async () => { b.disabled = true; b.textContent = 'Running…'; const r = await post(`/api/territories/${b.dataset.run}/discover`); const x = r.results?.[0] || {}; toast(x.error ? x.error : `Found ${x.found}, ${x.new} new (${x.qualifiedNew} above quality threshold), ${x.duplicates} duplicates merged${x.errors?.length ? ` · ${x.errors.join('; ')}` : ''}`, 7000); VIEWS.targeting(page); })));
  $$('[data-del]', page).forEach((b) => (b.onclick = guard(async () => { if (!(await confirmDialog('Delete this territory?', 'The leads it found are kept.', 'Delete', true))) return; await api(`/api/territories/${b.dataset.del}`, { method: 'DELETE' }); VIEWS.targeting(page); })));
  $$('[data-delicp]', page).forEach((b) => (b.onclick = guard(async () => { if (!(await confirmDialog('Delete this ideal customer profile?', 'All leads will be re-scored.', 'Delete', true))) return; await api(`/api/icps/${b.dataset.delicp}`, { method: 'DELETE' }); VIEWS.targeting(page); })));
  const multi = (form, name) => $$(`[name=${name}] option:checked`, form).map((o) => o.value);
  const tf = $('#tf'); if (tf) tf.onsubmit = guard(async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(tf));
    const body = { name: f.name, type: f.type, zip: f.zip || undefined, radius_mi: ['radius', 'city', 'county', 'state'].includes(f.type) ? Number(f.radius_mi) : undefined, zips: f.zips ? f.zips.split(/[\s,]+/).filter(Boolean) : [], daily_target: Number(f.daily_target), industries: multi(tf, 'industries') };
    if (f.type === 'polygon') body.polygon = JSON.parse(f.polygon || '[]');
    if (['city', 'county', 'state'].includes(f.type)) body[f.type] = f.place;
    await post('/api/territories', body); toast('Territory saved'); VIEWS.targeting(page);
  });
  $$('[data-editicp]', page).forEach((b) => (b.onclick = () => {
    const i = icps.find((x) => String(x.id) === b.dataset.editicp); const f = $('#icpf');
    if (!i || !f) return;
    f.id.value = i.id; f.name.value = i.name || ''; f.product.value = i.product || '';
    for (const [field, vals] of [['industries', i.industries], ['needs', i.needs]]) [...f[field].options].forEach((o) => { o.selected = vals.includes(o.value); });
    for (const k of ['min_employees', 'max_employees', 'min_years', 'max_years', 'deal_value']) f[k].value = i[k] ?? '';
    f.max_distance_mi.value = i.max_distance_mi != null ? String(i.max_distance_mi) : '';
    $('#icptitle').textContent = `Edit: ${i.name}`; $('#icpsave').textContent = 'Save changes'; $('#icpnew').hidden = false;
    $('#icpdetails').open = true; $('#icpdetails').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  const icpNew = $('#icpnew'); if (icpNew) icpNew.onclick = () => VIEWS.targeting(page);
  const icpf = $('#icpf'); if (icpf) icpf.onsubmit = guard(async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(icpf)); const n = (v) => (v === '' || v == null ? null : Number(v));
    await post('/api/icps', { id: f.id ? Number(f.id) : undefined, name: f.name, product: f.product, industries: multi(icpf, 'industries'), needs: multi(icpf, 'needs'), min_employees: n(f.min_employees), max_employees: n(f.max_employees), min_years: n(f.min_years), max_years: n(f.max_years), max_distance_mi: n(f.max_distance_mi), deal_value: n(f.deal_value) });
    toast(f.id ? 'Profile updated; all leads re-scored' : 'Profile saved; all leads re-scored'); VIEWS.targeting(page);
  });
  const pt = $('#ptest'); if (pt) pt.onclick = guard(async () => {
    pt.disabled = true; pt.textContent = 'Testing…'; $('#ptestres').textContent = 'Contacting each data server from your server (up to 20 seconds)…';
    const r = await post('/api/providers/test');
    $('#ptestres').innerHTML = `${r.osm.map((x) => `<div>${x.ok ? '<span class="badge ok">✓ reachable</span>' : '<span class="badge err">✕ failed</span>'} OpenStreetMap · ${esc(x.server)} · ${x.ms} ms${x.error ? ` — ${esc(x.error)}` : ''}</div>`).join('')}${r.google ? `<div>${r.google.ok ? '<span class="badge ok">✓ reachable</span>' : '<span class="badge err">✕ failed</span>'} Google Places · ${r.google.ms} ms${r.google.error ? ` — ${esc(r.google.error)}` : ''}</div>` : ''}`;
    pt.disabled = false; pt.textContent = 'Test connections';
  });
  $('#qd').onsubmit = guard(async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    $('#qdres').textContent = 'Searching providers…';
    const r = await post('/api/discover', { zip: f.zip, radius_mi: Number(f.radius_mi), industries: f.industry ? [f.industry] : [], target: Number(f.target) });
    $('#qdres').innerHTML = `Checked <b>${r.found}</b> listings · <b>${r.new}</b> new (${r.qualifiedNew} above quality threshold, ${r.belowThreshold} below) · ${r.duplicates} duplicates merged · ${r.outside} outside area${r.notes?.length ? `<div class="tiny muted">${r.notes.map(esc).join('<br>')}</div>` : ''}${r.errors.length ? `<div class="callout warn" style="margin-top:6px">${r.errors.map(esc).join('<br>')}</div>` : ''} <a href="#/prospects" id="seeit">See prospects →</a>`;
    $('#seeit').onclick = () => { state.prospectQuery = { zip: f.zip, radius: f.radius_mi, industry: f.industry }; };
  });
};

// ---------- agents ----------
VIEWS.agents = async (page) => {
  const d = await api('/api/agents');
  page.innerHTML = `<div class="page-head"><div><h1>AI agents</h1><p>Specialized agents run on schedules and on demand. None of them can send a message — outreach always waits for human approval.</p></div></div>
    <div class="bento"><div class="card span-12"><div class="tbl-wrap"><table><tr><th>Agent</th><th>Responsibility</th><th class="n">Runs</th><th class="n">Items</th><th class="n">Errors</th><th>Last run</th><th></th></tr>
      ${d.agents.map((a) => `<tr><td><b>${esc(a.label)}</b></td><td class="tiny">${esc(a.does)}</td><td class="n">${a.runs}</td><td class="n">${a.items}</td><td class="n">${a.errors}</td><td>${ago(a.lastRun)}</td><td>${can('rep') ? `<button class="btn sm" data-agent="${a.key}">Run</button>` : ''}</td></tr>`).join('')}</table></div></div>
    <div class="card span-12"><header><h2>Recent runs</h2></header><div class="tbl-wrap"><table><tr><th>When</th><th>Agent</th><th>Trigger</th><th class="n">Items</th><th class="n">Duration</th><th>Status</th></tr>
      ${d.recent.map((r) => `<tr><td>${ago(r.started_at)}</td><td>${esc(r.agent)}</td><td class="tiny">${esc(r.trigger)}</td><td class="n">${r.items}</td><td class="n">${r.ms ?? '—'} ms</td><td><span class="badge ${r.status === 'ok' ? 'ok' : r.status === 'error' ? 'err' : 'neutral'}">${esc(r.status)}</span> <span class="tiny muted">${esc(r.error || '')}</span></td></tr>`).join('')}</table></div></div></div>`;
  $$('[data-agent]', page).forEach((b) => (b.onclick = guard(async () => { b.disabled = true; b.textContent = 'Running…'; const r = await post(`/api/agents/${b.dataset.agent}/run`); toast(`${b.dataset.agent}: ${r.items} item(s)`); VIEWS.agents(page); })));
};

// ---------- settings ----------
VIEWS.settings = async (page) => {
  const [s, users, audit, tokens] = await Promise.all([api('/api/settings'), can('admin') ? api('/api/users') : [], can('admin') ? api('/api/audit') : [], api('/api/me/tokens')]);
  const W = s.scoring.weights;
  const field = (g, k, label, type = 'text', extra = '') => `<label class="f">${label}<input type="${type}" data-g="${g}" data-k="${k}" value="${esc(Array.isArray(s[g][k]) ? s[g][k].join(', ') : s[g][k] ?? '')}" ${extra} ${can('admin') ? '' : 'disabled'}></label>`;
  const embed = `<div data-sab-form="consultation"></div>\n<div data-sab-chat></div>\n<script src="${location.origin}/embed.js" data-endpoint="${location.origin}"></script>`;
  page.innerHTML = `<div class="page-head"><div><h1>Settings</h1><p>${can('admin') ? 'Changes apply immediately and are audit-logged.' : 'Read-only — only admins can change settings.'}</p></div></div>
  <div class="bento">
    <div class="card span-6"><header><h2>Company & compliance</h2></header><div class="form-grid">
      ${field('company', 'name', 'Company name')}${field('company', 'senderName', 'Sender name')}${field('company', 'senderEmail', 'Sender email', 'email')}
      ${field('company', 'physicalAddress', 'Physical postal address (CAN-SPAM)')}${field('company', 'offer', 'What you sell')}${field('company', 'hqZip', 'HQ ZIP (distance reference)')}${field('company', 'bookingUrl', 'Booking link')}${field('company', 'website', 'Website')}</div>
      ${can('admin') ? '<button class="btn primary" data-save="company" style="margin-top:12px">Save</button>' : ''}</div>
    <div class="card span-6"><header><h2>Automation</h2></header><div class="form-grid">
      ${field('automation', 'dailyDiscoveryTarget', 'Daily discovery target', 'number')}${field('automation', 'weeklyDiscoveryTarget', 'Weekly discovery target', 'number')}${field('automation', 'minQualityScore', 'Minimum lead quality score', 'number')}
      ${field('automation', 'refreshDays', 'Refresh records every (days)', 'number')}${field('automation', 'discoveryCron', 'Discovery schedule (cron)')}${field('automation', 'sequenceCron', 'Follow-up schedule (cron)')}${field('automation', 'stalledCron', 'Daily maintenance (cron)')}${field('automation', 'googleCostPerRequest', 'Google Places cost per request (USD, from your billing)', 'number', 'step="0.001" min="0" max="1"')}</div>
      <div class="chips" style="margin-top:10px">${state.meta.providers.map((p) => `<label class="chip ${s.automation.providers.includes(p.name) ? 'on' : ''}"><input type="checkbox" data-prov="${p.name}" ${s.automation.providers.includes(p.name) ? 'checked' : ''} ${can('admin') ? '' : 'disabled'} hidden>${esc(p.label)}</label>`).join('')}</div>
      ${can('admin') ? '<button class="btn primary" data-save="automation" style="margin-top:12px">Save</button>' : ''}</div>
    <div class="card span-6"><header><h2>Outreach controls</h2></header><div class="form-grid">
      <label class="f">Human approval required<select data-g="outreach" data-k="requireApproval" data-bool ${can('admin') ? '' : 'disabled'}><option value="true" ${s.outreach.requireApproval ? 'selected' : ''}>Yes</option><option value="false" ${s.outreach.requireApproval ? '' : 'selected'}>No (still compliance-checked)</option></select></label>
      ${field('outreach', 'maxTouchesPer30Days', 'Max touches per lead / 30 days', 'number')}${field('outreach', 'minDaysBetweenTouches', 'Min days between touches', 'number')}${field('outreach', 'followUpIntervalsDays', 'Follow-up intervals (days)')}${field('outreach', 'dailySendCap', 'Daily send cap', 'number')}
      <label class="f">Sending<select data-g="outreach" data-k="provider" ${can('admin') ? '' : 'disabled'}><option value="manual">Manual (copy & mark sent)</option><option value="resend" ${s.outreach.provider === 'resend' ? 'selected' : ''}>Resend API</option></select></label></div>
      ${can('admin') ? '<button class="btn primary" data-save="outreach" style="margin-top:12px">Save</button>' : ''}</div>
    <div class="card span-6"><header><h2>Scoring weights</h2><span class="sub" id="wsum">Total ${Object.values(W).reduce((a, b) => a + b, 0)} / 100</span></header>
      ${Object.entries(W).map(([k, v]) => `<div class="factor"><div>${esc(k)}</div><input type="range" min="0" max="40" value="${v}" data-w="${k}" ${can('admin') ? '' : 'disabled'} aria-label="${esc(k)} weight"><div class="num tiny" id="wv-${k}">${v}</div></div>`).join('')}
      <p class="tiny muted">Hot ≥ ${s.scoring.thresholds.hot}, warm ≥ ${s.scoring.thresholds.warm}, cold ≥ ${s.scoring.thresholds.cold}. Evidence gates always apply regardless of weights.</p>
      ${can('admin') ? '<button class="btn primary" id="savew">Save & re-score all</button>' : ''}</div>
    <div class="card span-12"><header><h2>Deliverability</h2><span class="sub">Verification, automatic pause and warm-up</span></header>
      <div class="form-grid">
        <label class="f">Verify emails at approval<select data-dv="verifyBeforeApproval" data-type="bool" ${can('admin') ? '' : 'disabled'}><option value="true" ${s.deliverability.verifyBeforeApproval ? 'selected' : ''}>Yes</option><option value="false" ${s.deliverability.verifyBeforeApproval ? '' : 'selected'}>No</option></select></label>
        <label class="f">Re-verify after (days)<input type="number" data-dv="reverifyDays" value="${s.deliverability.reverifyDays}" ${can('admin') ? '' : 'disabled'}></label>
        <label class="f">Automatic pause<select data-dv="autoPause" data-type="bool" ${can('admin') ? '' : 'disabled'}><option value="true" ${s.deliverability.autoPause ? 'selected' : ''}>On</option><option value="false" ${s.deliverability.autoPause ? '' : 'selected'}>Off</option></select></label>
        <label class="f">Max hard bounce rate (%)<input type="number" step="0.1" data-dv="maxBounceRate" value="${s.deliverability.maxBounceRate}" ${can('admin') ? '' : 'disabled'}></label>
        <label class="f">Max spam complaint rate (%)<input type="number" step="0.01" data-dv="maxComplaintRate" value="${s.deliverability.maxComplaintRate}" ${can('admin') ? '' : 'disabled'}></label>
        <label class="f">Window (days)<input type="number" data-dv="windowDays" value="${s.deliverability.windowDays}" ${can('admin') ? '' : 'disabled'}></label>
        <label class="f">Min sends before bounce checks<input type="number" data-dv="minSample" value="${s.deliverability.minSample}" ${can('admin') ? '' : 'disabled'}></label>
        <label class="f">Soft bounces before "risky"<input type="number" data-dv="softBounceLimit" value="${s.deliverability.softBounceLimit}" ${can('admin') ? '' : 'disabled'}></label>
        <label class="f">DKIM selectors to check<input type="text" data-dv="dkimSelectors" data-type="list" value="${esc(s.deliverability.dkimSelectors.join(', '))}" ${can('admin') ? '' : 'disabled'}></label>
      </div>
      <h3 style="margin-top:14px">Warm-up for a new sending domain</h3>
      <div class="form-grid" style="margin-top:6px">
        <label class="f">Warm-up<select id="wu-enabled" ${can('admin') ? '' : 'disabled'}><option value="false">Off</option><option value="true" ${s.deliverability.warmup.enabled ? 'selected' : ''}>On${s.deliverability.warmup.startDate ? ` (since ${day(s.deliverability.warmup.startDate)})` : ''}</option></select></label>
        <label class="f">Day-1 sends<input type="number" id="wu-start" value="${s.deliverability.warmup.startCap}" ${can('admin') ? '' : 'disabled'}></label>
        <label class="f">Daily increase (%)<input type="number" id="wu-pct" value="${s.deliverability.warmup.dailyIncreasePct}" ${can('admin') ? '' : 'disabled'}></label>
      </div>
      <p class="tiny muted">The limit grows each day until it reaches the daily send cap (Outreach controls). Demo records never count.</p>
      ${can('admin') ? '<button class="btn primary" id="save-dv" style="margin-top:12px">Save deliverability settings</button>' : ''}</div>
    <div class="card span-12"><header><h2>Speed to lead</h2><span class="sub">Response deadlines for high-intent moments</span></header>
      <div class="form-grid">
        <label class="f">Response deadlines<select id="sla-enabled" ${can('admin') ? '' : 'disabled'}><option value="true" ${s.sla.enabled ? 'selected' : ''}>On</option><option value="false" ${s.sla.enabled ? '' : 'selected'}>Off</option></select></label>
        ${Object.entries(state.meta.signalTypes).filter(([, v]) => ['verified_intent', 'engagement'].includes(v.category)).map(([k, v]) => `<label class="f">${esc(v.label)} (min)<input type="number" min="1" max="10080" data-sla-target="${k}" value="${s.sla.targets[k] ?? ''}" placeholder="not timed" ${can('admin') ? '' : 'disabled'}></label>`).join('')}
      </div>
      <h3 style="margin-top:14px">Business hours</h3>
      <div class="row" style="margin-top:6px"><select id="bh-enabled" aria-label="Business hours for response deadlines" ${can('admin') ? '' : 'disabled'}><option value="false">Clock runs 24/7</option><option value="true" ${s.sla.businessHours.enabled ? 'selected' : ''}>Count business hours only</option></select>
        <input type="number" id="bh-start" min="0" max="23" value="${s.sla.businessHours.start}" style="width:70px" aria-label="Start hour"> to <input type="number" id="bh-end" min="1" max="24" value="${s.sla.businessHours.end}" style="width:70px" aria-label="End hour"> <span class="tiny muted">hours in ${esc(state.meta.tz)} (server TZ setting)</span></div>
      <div class="chips" style="margin-top:8px">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((dname, i) => `<label class="chip ${s.sla.businessHours.days.includes(i) ? 'on' : ''}"><input type="checkbox" data-bh-day="${i}" ${s.sla.businessHours.days.includes(i) ? 'checked' : ''} hidden ${can('admin') ? '' : 'disabled'}>${dname}</label>`).join('')}</div>
      <h3 style="margin-top:14px">Auto-assign new leads to</h3>
      <div class="chips" style="margin-top:6px">${['rep', 'manager', 'admin'].map((r) => `<label class="chip ${s.sla.assignRoles.includes(r) ? 'on' : ''}"><input type="checkbox" data-assign-role="${r}" ${s.sla.assignRoles.includes(r) ? 'checked' : ''} hidden ${can('admin') ? '' : 'disabled'}>${r}s</label>`).join('')}<span class="tiny muted">Whoever has the fewest open deadlines gets the lead.</span></div>
      <h3 style="margin-top:14px">Instant acknowledgement</h3>
      <p class="tiny muted">Emails website inquiries right away from this approved template. It needs a sending provider (otherwise it waits in Outreach to be sent) and never stops the response clock. Placeholders: {first_name} {business} {company} {sender}.</p>
      <div class="form-grid"><label class="f">Status<select id="ack-enabled" ${can('admin') ? '' : 'disabled'}><option value="false">Off</option><option value="true" ${s.sla.autoAck.enabled ? 'selected' : ''}>On</option></select></label><label class="f" style="grid-column:span 2">Subject<input type="text" id="ack-subject" value="${esc(s.sla.autoAck.subject)}" ${can('admin') ? '' : 'disabled'}></label></div>
      <textarea id="ack-body" rows="5" style="margin-top:8px" ${can('admin') ? '' : 'disabled'} aria-label="Acknowledgement body">${esc(s.sla.autoAck.body)}</textarea>
      <div class="tiny muted">${s.sla.autoAck.approvedAt ? `Approved by ${esc(s.sla.autoAck.approvedByEmail || 'admin')} on ${day(s.sla.autoAck.approvedAt)}. Saving again re-approves.` : 'Not yet approved — saving as an admin approves the template.'}</div>
      ${can('admin') ? '<button class="btn primary" id="save-sla" style="margin-top:12px">Save speed-to-lead settings</button>' : ''}</div>
    <div class="card span-6"><header><h2>Integrations</h2></header><div class="tbl-wrap"><table>${state.meta.integrations.map((i) => `<tr><td><b>${esc(i.name)}</b><div class="tiny muted">${esc(i.use)}</div></td><td><span class="badge ${/connected|enabled|available/.test(i.status) ? 'ok' : 'neutral'}">${esc(i.status)}</span></td><td class="tiny muted">${esc(i.env)}</td></tr>`).join('')}</table></div></div>
    <div class="card span-6"><header><h2>Website embed (B12 or any site)</h2></header><p class="tiny muted">Paste into a B12 "Custom code / HTML" block. Forms post to this server; leads are enriched and routed automatically. Landing pages: <a href="/l/healthcare/27610" target="_blank">/l/healthcare/27610</a></p><textarea rows="4" readonly aria-label="Website embed code">${esc(embed)}</textarea>
      <h3 style="margin-top:12px">Import / export</h3><div class="row"><a class="btn sm" href="/api/export/leads.csv">Export leads CSV</a>${can('manager') ? '<label class="btn sm">Import CSV<input type="file" id="csvf" accept=".csv" hidden></label>' : ''}</div><p class="tiny muted">CSV columns: name, address, city, state, zip, phone, website, email, industry, naics, lat, lng. Only import data you're licensed to use.</p></div>
    <div class="card span-6"><header><h2>Your account</h2></header><p class="tiny muted">Signed in as ${esc(state.me.email)} (${esc(state.me.role)}). Changing your password signs you out on every other device.</p>
      <button class="btn sm" id="mypw">Change my password</button></div>
    <div class="card span-6"><header><h2>Claude connector</h2></header>
      <p class="tiny muted" style="margin-top:0">Use SkipAlphaBuzi from Claude: search and open leads, see your day, add businesses you found (with their source), add notes and draft outreach. Claude acts as you, with your role (${esc(state.me.role)}${can('rep') ? '' : ': read-only'}). It can never send email: drafts wait for approval here.</p>
      <ol class="tiny" style="padding-left:18px;margin:6px 0">
        <li>Create a token below and copy it (it's shown once).</li>
        <li>In Claude, open <b>Settings › Connectors › Add custom connector</b>.</li>
        <li>Server URL: <code>${esc(location.origin)}/mcp</code></li>
        <li>Authentication: request header <code>Authorization</code> with value <code>Bearer</code> followed by a space and your token.</li>
      </ol>
      ${tokens.length ? `<div class="tbl-wrap"><table><tr><th>Name</th><th>Token</th><th>Created</th><th>Last used</th><th><span class="sr-only">Actions</span></th></tr>${tokens.map((t) => `<tr><td>${esc(t.name)}</td><td class="tiny"><code>${esc(t.prefix)}…</code></td><td class="tiny muted">${day(t.created_at)}</td><td class="tiny muted">${t.last_used_at ? ago(t.last_used_at) : 'never'}</td><td><button class="btn sm danger" data-tokrevoke="${t.id}" data-name="${esc(t.name)}">Revoke</button></td></tr>`).join('')}</table></div>` : '<p class="tiny muted">No tokens yet.</p>'}
      <button class="btn sm primary" id="tokcreate" style="margin-top:8px">Create token</button></div>
    ${can('admin') ? `<div class="card span-6"><header><h2>Users & roles</h2></header><div class="tbl-wrap"><table>${users.map((u) => `<tr class="${u.disabled_at ? 'muted' : ''}"><td>${esc(u.email)}${u.disabled_at ? ' <span class="badge">disabled</span>' : ''}</td><td>${esc(u.role)}</td><td class="tiny muted">${day(u.created_at)}</td>
        <td class="tiny">${u.id === state.me.id ? '<span class="muted">you</span>' : `${u.disabled_at ? `<button class="btn sm" data-uenable="${u.id}">Enable</button>` : `<button class="btn sm danger" data-udisable="${u.id}" data-email="${esc(u.email)}">Disable</button>`} <button class="btn sm" data-upw="${u.id}" data-email="${esc(u.email)}">Reset password</button>`}</td></tr>`).join('')}</table></div>
      <form id="uf" class="form-grid" style="margin-top:10px"><input type="email" name="email" placeholder="email" required><input type="text" name="name" placeholder="name"><select name="role" aria-label="Role"><option>rep</option><option>manager</option><option>viewer</option><option>admin</option></select><input type="password" name="password" placeholder="password (10+ chars)" required minlength="10"><button class="btn sm primary">Add user</button></form></div>
    <div class="card span-6"><header><h2>Audit log</h2></header><div class="tbl-wrap" style="max-height:300px"><table>${audit.map((a) => `<tr><td class="tiny">${ago(a.at)}</td><td class="tiny">${esc(a.email || 'system')}</td><td class="tiny">${esc(a.action)}</td><td class="tiny muted">${esc(a.entity_id || '')}</td></tr>`).join('')}</table></div></div>` : ''}
  </div>`;
  const collect = (g) => {
    const out = { ...s[g] };
    $$(`[data-g="${g}"]`, page).forEach((el) => {
      const k = el.dataset.k; let v = el.value;
      if (el.dataset.bool !== undefined) v = v === 'true';
      else if (el.type === 'number') v = Number(v);
      else if (Array.isArray(s[g][k])) v = v.split(/[\s,]+/).filter(Boolean).map((x) => (isNaN(x) ? x : Number(x)));
      out[k] = v;
    });
    if (g === 'automation') out.providers = $$('[data-prov]', page).filter((c) => c.checked).map((c) => c.dataset.prov);
    return out;
  };
  $$('[data-prov]', page).forEach((c) => c.addEventListener('change', () => c.parentElement.classList.toggle('on', c.checked)));
  $$('[data-save]', page).forEach((b) => (b.onclick = guard(async () => { await api(`/api/settings/${b.dataset.save}`, { method: 'PUT', body: collect(b.dataset.save) }); toast('Saved'); })));
  $$('[data-w]', page).forEach((r) => (r.oninput = () => { $(`#wv-${r.dataset.w}`).textContent = r.value; $('#wsum').textContent = `Total ${$$('[data-w]', page).reduce((a, x) => a + Number(x.value), 0)} / 100`; }));
  $$('[data-bh-day], [data-assign-role]', page).forEach((c) => c.addEventListener('change', () => c.parentElement.classList.toggle('on', c.checked)));
  const sdv = $('#save-dv'); if (sdv) sdv.onclick = guard(async () => {
    const body = { ...s.deliverability };
    $$('[data-dv]', page).forEach((el) => { const k = el.dataset.dv; body[k] = el.dataset.type === 'bool' ? el.value === 'true' : el.dataset.type === 'list' ? el.value.split(/[\s,]+/).filter(Boolean) : Number(el.value); });
    const on = $('#wu-enabled').value === 'true';
    body.warmup = { ...s.deliverability.warmup, enabled: on, startDate: on ? s.deliverability.warmup.startDate : null, startCap: Number($('#wu-start').value), dailyIncreasePct: Number($('#wu-pct').value) };
    await api('/api/settings/deliverability', { method: 'PUT', body }); toast('Deliverability settings saved'); VIEWS.settings(page);
  });
  const ss = $('#save-sla'); if (ss) ss.onclick = guard(async () => {
    const targets = {};
    $$('[data-sla-target]', page).forEach((i) => { if (i.value !== '') targets[i.dataset.slaTarget] = Number(i.value); });
    await api('/api/settings/sla', { method: 'PUT', body: {
      enabled: $('#sla-enabled').value === 'true', targets,
      businessHours: { enabled: $('#bh-enabled').value === 'true', start: Number($('#bh-start').value), end: Number($('#bh-end').value), days: $$('[data-bh-day]', page).filter((c) => c.checked).map((c) => Number(c.dataset.bhDay)) },
      assignRoles: $$('[data-assign-role]', page).filter((c) => c.checked).map((c) => c.dataset.assignRole),
      autoAck: { ...s.sla.autoAck, enabled: $('#ack-enabled').value === 'true', subject: $('#ack-subject').value, body: $('#ack-body').value }
    } });
    toast('Speed-to-lead settings saved'); VIEWS.settings(page);
  });
  const sw = $('#savew'); if (sw) sw.onclick = guard(async () => { const weights = Object.fromEntries($$('[data-w]', page).map((r) => [r.dataset.w, Number(r.value)])); await api('/api/settings/scoring', { method: 'PUT', body: { weights } }); toast('Weights saved; all leads re-scored'); });
  $('#tokcreate').onclick = guard(async () => {
    const v = await formDialog({ title: 'Create a Claude connector token', intro: 'Name it after where you will use it, for example "Claude on my laptop".', fields: [{ name: 'name', label: 'Name', value: 'Claude', required: true }], ok: 'Create token' });
    if (!v) return;
    const t = await post('/api/me/tokens', { name: v.name });
    const d = document.createElement('dialog'); d.className = 'dlg';
    d.innerHTML = `<form method="dialog" class="stack"><h2>Copy your token now</h2>
      <p class="tiny muted" style="margin:0">It won't be shown again. Anyone with it can use SkipAlphaBuzi as you, so keep it private. You can revoke it at any time.</p>
      <label class="f">Token<input type="text" readonly id="toktext" value="${esc(t.token)}"></label>
      <label class="f">Server URL<input type="text" readonly value="${esc(location.origin)}/mcp"></label>
      <p class="tiny" style="margin:0">In Claude, add the request header <code>Authorization</code> with the value <code>Bearer ${esc(t.token.slice(0, 14))}…</code> (the word Bearer, a space, then the token).</p>
      <div class="row"><button class="btn primary" type="button" id="tokcopy">Copy token</button><button class="btn" value="done">Done</button></div></form>`;
    document.body.appendChild(d);
    d.querySelector('#tokcopy').onclick = async () => { try { await navigator.clipboard.writeText(t.token); toast('Token copied'); } catch { d.querySelector('#toktext').select(); toast('Select the token and copy it'); } };
    d.addEventListener('close', () => { d.remove(); VIEWS.settings(page); });
    d.showModal(); d.querySelector('#toktext').select();
  });
  $$('[data-tokrevoke]', page).forEach((b) => (b.onclick = guard(async () => {
    if (!(await confirmDialog(`Revoke "${b.dataset.name}"?`, 'Claude stops working with this token immediately.', 'Revoke', true))) return;
    await api(`/api/me/tokens/${b.dataset.tokrevoke}`, { method: 'DELETE' }); toast('Token revoked'); VIEWS.settings(page);
  })));
  $('#mypw').onclick = guard(async () => {
    const v = await formDialog({ title: 'Change my password', fields: [{ name: 'current', label: 'Current password', type: 'password', required: true }, { name: 'password', label: 'New password (10+ characters)', type: 'password', required: true }], ok: 'Change password' });
    if (!v) return;
    await post('/api/me/password', v); toast('Password changed. Other devices are signed out.');
  });
  $$('[data-udisable]', page).forEach((b) => (b.onclick = guard(async () => {
    if (!(await confirmDialog(`Disable ${b.dataset.email}?`, 'They are signed out immediately and can no longer sign in. Their open leads, tasks and response deadlines are reassigned to you. History is kept.', 'Disable user', true))) return;
    const r = await api(`/api/users/${b.dataset.udisable}`, { method: 'DELETE' });
    toast(`Disabled. Reassigned ${r.reassignedLeads} lead(s) and ${r.reassignedDeadlines} deadline(s) to you.`); VIEWS.settings(page);
  })));
  $$('[data-uenable]', page).forEach((b) => (b.onclick = guard(async () => { await post(`/api/users/${b.dataset.uenable}/enable`); toast('User enabled'); VIEWS.settings(page); })));
  $$('[data-upw]', page).forEach((b) => (b.onclick = guard(async () => {
    const v = await formDialog({ title: `Reset password for ${b.dataset.email}`, intro: 'They are signed out everywhere and must use the new password. Share it with them privately.', fields: [{ name: 'password', label: 'New password (10+ characters)', type: 'password', required: true }], ok: 'Reset password' });
    if (!v) return;
    await post(`/api/users/${b.dataset.upw}/password`, v); toast('Password reset');
  })));
  const uf = $('#uf'); if (uf) uf.onsubmit = guard(async (e) => { e.preventDefault(); await post('/api/users', Object.fromEntries(new FormData(uf))); toast('User added'); VIEWS.settings(page); });
  const cf = $('#csvf'); if (cf) cf.onchange = guard(async () => { const text = await cf.files[0].text(); const r = await post('/api/import/leads', { csv: text, source: 'import' }); toast(`Imported: ${r.created} new, ${r.merged} merged, ${r.skipped} skipped`, 6000); });
};

// ---------- assistant ----------
const SUGGEST = ['Find healthcare businesses within 25 miles of ZIP code 27610', 'Identify 50 construction companies with outdated websites', 'Show businesses that recently opened within my territory', 'Identify my highest-priority warm leads', 'Find businesses that may benefit from AI automation', 'Generate personalized outreach for qualified prospects', 'Show which industries have the highest conversion rates', 'Identify opportunities that require immediate follow-up', 'Recommend the next best action for each opportunity', 'Create a weekly sales performance report', 'Why are we losing deals?', 'Where do deals stall?', 'Show revenue by source', 'Are our lead scores accurate?'];
function renderAssistant() {
  const a = $('#asst');
  a.innerHTML = `<header><div class="logo" style="width:26px;height:26px;font-size:12px">✦</div><b>Sales assistant</b><span class="tiny muted">${state.meta.ai ? 'Claude' : 'rules mode'}</span><button class="icon-btn right" id="aclose" aria-label="Close assistant">${icon('x')}</button></header>
    <div class="msgs" id="amsgs"><div class="msg bot">Ask me to find prospects, prioritize leads, draft outreach or report on performance. I'll ask before anything is sent.</div></div>
    <div class="suggest" id="asug">${SUGGEST.slice(0, 5).map((s) => `<button class="chip">${esc(s)}</button>`).join('')}</div>
    <form id="aform"><input type="text" id="ain" placeholder="e.g. Find dentists within 10 miles of 27606" aria-label="Ask the assistant" autocomplete="off"><button class="btn primary">Send</button></form>`;
  $('#aclose').onclick = toggleAssistant;
  $$('#asug .chip').forEach((c) => (c.onclick = () => askAssistant(c.textContent)));
  $('#aform').onsubmit = (e) => { e.preventDefault(); const v = $('#ain').value.trim(); if (v) askAssistant(v); $('#ain').value = ''; };
}
function toggleAssistant() { $('#asst').classList.toggle('on'); if ($('#asst').classList.contains('on')) $('#ain').focus(); }
function renderResult(r) {
  if (r.type === 'leads') { const L = r.data.leads || []; return L.length ? `<table>${L.slice(0, 12).map((l) => `<tr class="click" data-lead="${l.id}"><td>${scoreRing(l.score, l.class)}</td><td><b>${esc(l.name)}</b> ${demoBadge(l.is_demo)}<div class="tiny muted">${esc(l.industry)} · ${esc(l.city || '')} ${l.distance_mi != null ? `· ${l.distance_mi} mi` : ''}</div></td></tr>`).join('')}</table>${L.length > 12 ? `<div class="tiny muted">+${L.length - 12} more in Prospects</div>` : ''}` : ''; }
  if (r.type === 'outreach') return (r.data || []).map((o) => `<div class="tiny">✉ ${esc(o.name)} — ${esc(o.subject)} <span class="badge neutral">${esc(o.status || 'pending')}</span></div>`).join('') + (r.data?.length ? '<a href="#/outreach" class="tiny">Review in Outreach →</a>' : '');
  if (r.type === 'confirm') return `<div class="callout warn tiny" style="margin-top:4px">${esc(r.data.summary)}?<div class="row" style="margin-top:6px"><button class="btn sm primary" data-confirm="${esc(r.data.id)}">Confirm</button><button class="btn sm" data-cancel>Cancel</button></div></div>`;
  if (r.type === 'table') { const rows = r.data || []; if (!rows.length) return ''; const cols = Object.keys(rows[0]).filter((k) => !['id'].includes(k)); return `<div class="tbl-wrap"><table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${rows.slice(0, 15).map((x) => `<tr ${x.id ? `class="click" data-lead="${x.id}"` : ''}>${cols.map((c) => `<td>${esc(x[c] ?? '—')}</td>`).join('')}</tr>`).join('')}</table></div>`; }
  if (r.type === 'followups') { const d = r.data; const sec = (t, a, f) => (a.length ? `<b class="tiny">${t}</b>${a.slice(0, 6).map((x) => `<div class="tiny click" data-lead="${x.id || x.lead_id}">• ${f(x)}</div>`).join('')}` : ''); return sec('Response deadlines', d.responseDeadlines || [], (x) => `${esc(x.name)} — ${esc(x.signal_title)} ${clock(x.due_at)}`) + sec('Verified intent awaiting response', d.verifiedIntentAwaitingResponse, (x) => `${esc(x.name)}: ${esc(x.title)}`) + sec('Replies to follow up', d.repliesAwaitingFollowUp, (x) => `${esc(x.name)} (${esc(x.response)})`) + sec('Stalled', d.stalled, (x) => `${esc(x.name)} — ${x.idleDays}d in ${esc(x.stage)}`) + sec('Tasks due', d.tasksDue, (x) => esc(x.title)); }
  if (r.type === 'report') { const d = r.data; return `<div class="tiny"><b>${esc(d.period)}</b>${d.includesDemo ? ' ' + demoBadge(1) : ''}<br>Discovered ${d.discovered} · qualified ${d.qualified} · hot/warm now ${d.hotWarmNow}<br>Outreach sent ${d.outreachSent} · response rate ${pct(d.responseRate)} · meetings ${d.meetings}<br>Won ${d.won} (${money(d.revenue)}) · pipeline ${money(d.pipelineValue)} (weighted ${money(d.weightedPipeline)}) · stalled ${d.stalled}<br>${d.insights.map((i) => `• ${esc(i)}`).join('<br>')}</div>`; }
  return '';
}
async function askAssistant(text) {
  const box = $('#amsgs');
  box.insertAdjacentHTML('beforeend', `<div class="msg user">${esc(text)}</div><div class="msg bot" id="athink">Working…</div>`);
  box.scrollTop = box.scrollHeight; $('#asug').hidden = true;
  state.assistant.push({ role: 'user', content: text });
  try {
    const r = await post('/api/assistant', { text, history: state.assistant.slice(-6) });
    state.assistant.push({ role: 'assistant', content: r.text });
    $('#athink').outerHTML = `<div class="msg bot">${esc(r.text)}${r.results.map((x) => `<div class="res">${x.title && x.type !== 'confirm' ? `<b class="tiny">${esc(x.title)}</b>` : ''}${renderResult(x)}</div>`).join('')}</div>`;
  } catch (e) { $('#athink').outerHTML = `<div class="msg bot">⚠ ${esc(e.message)}</div>`; }
  const last = box.lastElementChild;
  bindLeadLinks(last);
  $$('[data-confirm]', last).forEach((b) => (b.onclick = guard(async () => { b.disabled = true; const r = await post(`/api/assistant/confirm/${b.dataset.confirm}`); b.closest('.callout').innerHTML = `Done. ${r.results ? r.results.map((x) => `#${x.id}: ${x.error || x.status}`).join(', ') : `${r.moved} moved`}`; refreshBehind(); })));
  $$('[data-cancel]', last).forEach((b) => (b.onclick = () => { b.closest('.callout').textContent = 'Cancelled — nothing was sent.'; }));
  box.scrollTop = box.scrollHeight;
}

// ---------- login & boot ----------
function renderLogin(msg = '') {
  $('#app').innerHTML = `<div class="login"><form class="card stack" id="lf"><div class="brand" style="padding:0"><div class="logo">S</div>SkipAlphaBuzi</div>
    <p class="muted" style="margin:0">AI-powered hyperlocal lead generation & sales intelligence.</p>
    ${msg ? `<div class="callout err">${esc(msg)}</div>` : ''}
    <label class="f">Email<input type="email" name="email" required autocomplete="username"></label>
    <label class="f">Password<input type="password" name="password" required autocomplete="current-password"></label>
    <button class="btn primary" style="justify-content:center">Sign in</button><p class="tiny muted" id="demohint"></p></form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try { await post('/api/auth/login', Object.fromEntries(new FormData(e.target))); boot(); } catch (err) { renderLogin(err.message); }
  };
  fetch('/api/public/info').then((r) => r.json()).then((i) => {
    if (!i.demoLogin) return;
    $('#demohint').innerHTML = `Public demo with synthetic data. Sign in as <b>${esc(i.demoLogin.email)}</b> / <b>${esc(i.demoLogin.password)}</b> (pre-filled).`;
    $('#lf [name=email]').value = i.demoLogin.email; $('#lf [name=password]').value = i.demoLogin.password;
  }).catch(() => {});
}
async function boot() {
  try { state.me = await api('/api/me'); } catch { return renderLogin(); }
  state.meta = await api('/api/meta');
  renderShell();
  route();
}
boot();
