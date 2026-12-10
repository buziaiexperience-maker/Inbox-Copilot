const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `$${Number(n || 0).toFixed(n >= 10 ? 2 : 4)}`;
let me = null;

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-fait-request': '1' }, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401) { showLogin(); throw new Error('Signed out'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 3500); }
const STATE_CLASS = { QA_PASSED: 'ok', APPROVED: 'ok', SCHEDULED: 'ok', PUBLISHED: 'ok', VERIFIED: 'ok', ANALYZED: 'ok', FAILED: 'bad', QUARANTINED: 'bad', CANCELLED: 'warn' };
const badge = (s) => `<span class="badge ${STATE_CLASS[s] || ''}">${esc(s)}</span>`;
const can = (role) => ({ viewer: 1, editor: 2, admin: 3 })[me?.role] >= ({ viewer: 1, editor: 2, admin: 3 })[role];

function showLogin() { $('#shell').hidden = true; $('#login').hidden = false; }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try { const r = await api('/api/login', { method: 'POST', body: f }); me = r.user; start(); } catch (err) { $('#loginError').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.hash = ''; showLogin(); });

async function refreshHeader() {
  const s = await api('/api/status');
  $('#modeBadge').textContent = `Mode: ${s.mode === 'semi' ? 'Semi-autonomous' : s.mode === 'full' ? 'Fully autonomous' : 'Manual'}`;
  $('#killBadge').hidden = !s.killSwitch;
  $('#pauseBadge').hidden = !s.paused;
  return s;
}

const views = {
  async overview() {
    const s = await refreshHeader();
    const c = s.counts;
    const pipeline = ['IDEA', 'RESEARCHED', 'SCRIPTED', 'FACT_CHECKED', 'STORYBOARDED', 'ASSETS_READY', 'RENDERED', 'QA_PASSED', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'VERIFIED', 'ANALYZED', 'FAILED', 'QUARANTINED'];
    const pct = (a, b) => Math.min(100, Math.round((a / (b || 1)) * 100));
    return `<h1 class="page">Overview</h1>
    <div class="panel"><h2>Emergency controls</h2><div class="row">
      ${s.killSwitch ? `<button class="primary" data-act="kill-off" ${can('admin') ? '' : 'disabled'}>Resume publishing</button>` : `<button class="danger" data-act="kill-on" ${can('editor') ? '' : 'disabled'}>STOP ALL PUBLISHING</button>`}
      ${s.paused ? `<button data-act="pause-off" ${can('editor') ? '' : 'disabled'}>Resume production</button>` : `<button data-act="pause-on" ${can('editor') ? '' : 'disabled'}>Pause production</button>`}
      <span class="muted">The kill switch blocks every new publishing action immediately. Pausing stops new AI and rendering work.</span></div></div>
    <div class="grid">
      <div class="tile"><div class="v">${s.bufferDays} / 7</div><div class="l">Days of production-ready content ahead</div></div>
      <div class="tile"><div class="v">${s.reserveReady}</div><div class="l">Evergreen reserve episodes ready</div></div>
      <div class="tile"><div class="v">${(c.QA_PASSED || 0)}</div><div class="l">Waiting for approval</div></div>
      <div class="tile"><div class="v" style="color:${s.failed + s.quarantined ? 'var(--bad)' : 'inherit'}">${s.failed + s.quarantined}</div><div class="l">Failed or quarantined</div></div>
      <div class="tile"><div class="v">${money(s.costs.today)}</div><div class="l">Spent today of ${money(s.costs.limits.dailyUsd)}</div><div class="bar ${pct(s.costs.today, s.costs.limits.dailyUsd) > 80 ? 'hot' : ''}"><span style="width:${pct(s.costs.today, s.costs.limits.dailyUsd)}%"></span></div></div>
      <div class="tile"><div class="v">${money(s.costs.month)}</div><div class="l">This month of ${money(s.costs.limits.monthlyUsd)}</div><div class="bar ${pct(s.costs.month, s.costs.limits.monthlyUsd) > 80 ? 'hot' : ''}"><span style="width:${pct(s.costs.month, s.costs.limits.monthlyUsd)}%"></span></div></div>
    </div>
    <div class="panel" style="margin-top:1rem"><h2>Pipeline</h2><div class="row">${pipeline.map((p) => `<a href="#episodes?state=${p}" style="text-decoration:none">${badge(p)} <b>${c[p] || 0}</b></a>`).join(' ')}</div></div>
    <div class="grid">
      <div class="panel"><h2>Providers</h2><table>
        <tr><td>AI</td><td>${s.llm.provider === 'mock' ? '<span class="badge warn">Demo mode (no API key)</span>' : `<span class="badge ok">Live</span> ${esc(s.llm.creative)} / ${esc(s.llm.routine)}`}</td></tr>
        <tr><td>Voice</td><td>${esc(s.tts)}</td></tr>
        <tr><td>YouTube</td><td>${s.platforms.youtube.configured ? (s.platforms.youtube.live ? '<span class="badge ok">Connected</span>' : '<span class="badge warn">Mock adapter</span>') : '<span class="badge">Not connected: packages only</span>'}</td></tr>
        <tr><td>Instagram</td><td>${s.platforms.instagram.configured ? (s.platforms.instagram.live ? '<span class="badge ok">Connected</span>' : '<span class="badge warn">Mock adapter</span>') : '<span class="badge">Not connected: packages only</span>'}</td></tr>
        <tr><td>Scheduler</td><td>${s.scheduler.enabled ? '<span class="badge ok">On</span>' : '<span class="badge warn">Off</span>'} ${esc(s.timezone)}</td></tr>
        <tr><td>Queue</td><td>${s.jobs.map((j) => `${esc(j.status)}: ${j.n}`).join(' · ') || 'empty'}${s.deadJobs ? ` · <a href="#logs">${s.deadJobs} dead</a>` : ''}</td></tr>
      </table></div>
      <div class="panel"><h2>Daily brief</h2>${s.daily ? `<p>${esc(s.daily.brief.brief)}</p>${s.daily.brief.risks.map((r) => `<p class="badge warn">${esc(r)}</p>`).join(' ')}` : '<p class="muted">No brief yet. It is written each morning by the Executive Producer agent.</p>'}
        ${can('editor') ? '<button data-act="daily">Write brief now</button>' : ''}</div>
      <div class="panel"><h2>Run now</h2><div class="row">${can('editor') ? `
        <button data-act="research">Research topics</button><button data-act="plan">Plan calendar</button>
        <button data-act="reserve">Top up evergreen reserve</button><button class="primary" data-act="tick">Run production step</button>` : '<span class="muted">Editors can run jobs.</span>'}</div>
        <p class="muted">The scheduler runs these automatically when enabled. "Run production step" advances up to five queued stages.</p></div>
    </div>`;
  },

  async calendar() {
    const c = await api('/api/calendar');
    return `<h1 class="page">Calendar</h1>
    <div class="cal">${c.days.map((d) => `<div class="day ${d.date === c.today ? 'today' : ''}"><div class="d">${new Date(d.date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
      ${d.episodes.map((e) => `<a href="#episode/${e.id}">${badge(e.state)}<br>${esc(e.topic)}${e.series_name ? `<br><small class="muted">${esc(e.series_name)}</small>` : ''}</a>`).join('') || '<span class="muted">open</span>'}</div>`).join('')}</div>
    <div class="panel" style="margin-top:1rem"><h2>Evergreen reserve</h2><p class="muted">Produced ahead of time. If a dated episode is not ready three hours before its slot, a ready reserve episode takes the slot automatically.</p>
    <table>${c.reserve.map((e) => `<tr><td><a href="#episode/${e.id}">${e.id}</a></td><td>${esc(e.topic)}</td><td>${badge(e.state)}</td></tr>`).join('') || '<tr><td class="muted">Empty</td></tr>'}</table></div>`;
  },

  async episodes(q) {
    const params = new URLSearchParams(q);
    const list = await api(`/api/episodes?${params}`);
    return `<h1 class="page">Episodes</h1>
    <form class="row" id="filter"><input name="q" placeholder="Search topics, scripts, hooks" value="${esc(params.get('q') || '')}">
      <select name="state"><option value="">All states</option>${['IDEA', 'RESEARCHED', 'SCRIPTED', 'FACT_CHECKED', 'STORYBOARDED', 'ASSETS_READY', 'RENDERED', 'QA_PASSED', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'VERIFIED', 'ANALYZED', 'FAILED', 'QUARANTINED', 'CANCELLED'].map((s) => `<option ${params.get('state') === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <button>Filter</button></form>
    <div class="panel" style="margin-top:.8rem"><table><tr><th>ID</th><th>Topic</th><th>Series</th><th>Date</th><th>State</th><th>Cost</th></tr>
    ${list.map((e) => `<tr><td><a href="#episode/${e.id}">${e.id}</a></td><td>${esc(e.topic)}${e.evergreen ? ' <span class="badge">evergreen</span>' : ''}<br><small class="muted">${esc(e.state_reason)}</small></td><td>${esc(e.series_name || '')} ${e.episode_number ? '#' + e.episode_number : ''}</td><td>${e.publish_date || '<span class="muted">reserve</span>'}</td><td>${badge(e.state)}</td><td>${money(e.cost)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No episodes yet. Run research and plan the calendar from the Overview.</td></tr>'}</table></div>`;
  },

  async episode(id) {
    const d = await api(`/api/episodes/${encodeURIComponent(id)}`);
    const e = d.episode, A = d.artifacts;
    const files = A.render?.files || {};
    const media = (f) => `/media/${e.id}/${f}`;
    const qa = A.qa;
    const actions = [];
    if (can('editor')) {
      if (e.state === 'QA_PASSED') actions.push(`<button class="primary" data-act="approve" data-id="${e.id}">Approve for publishing</button>`);
      if (['QA_PASSED', 'APPROVED', 'QUARANTINED', 'FAILED', 'RENDERED'].includes(e.state)) actions.push(`<button data-act="reject" data-id="${e.id}">Send back with notes</button>`);
      if (['FAILED', 'QUARANTINED'].includes(e.state)) actions.push(`<button data-act="retry" data-id="${e.id}">Retry from last good stage</button>`);
      if (!['PUBLISHED', 'VERIFIED', 'ANALYZED', 'CANCELLED'].includes(e.state)) actions.push(`<button data-act="advance" data-id="${e.id}">Run next stage</button>`, `<button data-act="cancel" data-id="${e.id}">Cancel</button>`);
    }
    const script = A.script;
    return `<h1 class="page">${esc(script?.working_title || e.topic)} ${badge(e.state)}</h1>
    <p class="muted">${e.id} · ${esc(e.category)} · ${esc(e.audience)} · ${esc(e.series_name || '')} #${e.episode_number || ''} · ${e.publish_date || 'reserve'} · regenerations ${e.regenerations}</p>
    ${e.state_reason ? `<p class="badge warn">${esc(e.state_reason)}</p>` : ''}
    <div class="row" style="margin:.6rem 0 1rem">${actions.join('')}</div>
    <div class="two">
      <div>
        ${files.master ? `<video controls preload="metadata" poster="${media('cover.jpg')}" src="${media('master.mp4')}"></video>
        <div class="row" style="margin-top:.5rem"><a href="${media('master.mp4')}" download>Master</a><a href="${media('clean.mp4')}" download>Clean</a><a href="${media('captions.srt')}" download>SRT</a><a href="${media('captions.vtt')}" download>VTT</a><a href="${media('cover.jpg')}" target="_blank">Cover</a><a href="${media('thumbnail.jpg')}" target="_blank">Thumbnail</a><a href="${media('script.md')}" target="_blank">Script .md</a><a href="${media('script.json')}" target="_blank">Script .json</a><a href="${media('production-report.md')}" target="_blank">Report</a></div>` : '<div class="panel muted">No video yet.</div>'}
        <div class="panel" style="margin-top:1rem"><h2>Quality gates</h2>${qa ? `<p>${qa.passed ? '<span class="badge ok">All gates passed</span>' : '<span class="badge bad">Blocked</span>'} Risk: <b>${esc(qa.risk)}</b> · Content: ${qa.contentMode === 'live' ? 'live AI' : '<span class="badge warn">demo (never sent to live platforms)</span>'}</p>
          ${qa.gates.map((g) => `<div class="gate">${g.ok ? '✅' : '❌'} <b>${esc(g.gate)}</b> <span class="detail">${esc(g.detail)}</span></div>`).join('')}` : '<p class="muted">Not reviewed yet.</p>'}</div>
        <div class="panel"><h2>Publishing</h2>${d.publications.length ? `<table>${d.publications.map((p) => `<tr><td>${esc(p.platform)}</td><td>${badge(p.status.toUpperCase())}</td><td>${p.remote_url ? `<a href="${esc(p.remote_url)}" target="_blank" rel="noopener">${esc(p.remote_id)}</a>` : esc(p.remote_id || '')}<br><small class="muted">${esc(p.last_error || p.scheduled_for || '')}</small></td></tr>`).join('')}</table>` : '<p class="muted">Not scheduled.</p>'}</div>
      </div>
      <div>
        <div class="tabs" role="tablist">${['script', 'factcheck', 'storyboard', 'metadata', 'history', 'assets'].map((t, i) => `<button role="tab" data-tab="${t}" aria-selected="${i === 0}">${t}</button>`).join('')}</div>
        <div data-pane="script">${script ? `<p><b>Hook:</b> ${esc(script.hook)}</p><p><b>Objective:</b> ${esc(script.learning_objective)} · <b>Humor:</b> ${esc(script.humor_mechanism)}</p>
          ${script.scenes.map((s, i) => `<div class="panel"><b>${i + 1}. ${esc(s.purpose)}</b> <span class="muted">${esc(A.storyboard?.scenes?.[i]?.layout || '')} · ${esc(s.on_screen_text)}</span>${s.lines.map((l) => `<div class="line"><b>${esc(l.speaker)}</b> <i class="muted">${esc(l.delivery)}</i><br>${esc(l.text)}</div>`).join('')}</div>`).join('')}` : '<p class="muted">No script yet.</p>'}</div>
        <div data-pane="factcheck" hidden>${A.factcheck ? `<p>Overall: ${badge(A.factcheck.overall.toUpperCase())} ${esc(A.factcheck.summary)}</p><table>${A.factcheck.claims.map((c) => `<tr><td>${badge(c.verdict.toUpperCase())}</td><td>${esc(c.claim)}<br><small class="muted">${esc(c.explanation)}</small>${c.source_urls.map((u) => `<br><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>`).join('')}</td></tr>`).join('')}</table>` : '<p class="muted">Not checked yet.</p>'}</div>
        <div data-pane="storyboard" hidden><pre>${esc(JSON.stringify(A.storyboard, null, 2) || 'No storyboard yet.')}</pre></div>
        <div data-pane="metadata" hidden>${A.promotion ? `<h3>YouTube</h3><p><b>${esc(A.promotion.youtube.title)}</b></p><pre>${esc(A.promotion.youtube.description)}</pre><p>${A.promotion.youtube.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join(' ')}</p><p><b>Pinned:</b> ${esc(A.promotion.youtube.pinned_comment)}</p>
          <h3>Instagram</h3><pre>${esc(A.promotion.instagram.caption)}\n\n${esc(A.promotion.instagram.hashtags.join(' '))}</pre><h3>Promotion ideas</h3><pre>${esc(JSON.stringify(A.promotion.promo, null, 2))}</pre>` : '<p class="muted">Not written yet.</p>'}</div>
        <div data-pane="history" hidden><table><tr><th>When</th><th>From</th><th>To</th><th>By</th><th>Reason</th></tr>${d.transitions.map((t) => `<tr><td>${new Date(t.at).toLocaleString()}</td><td>${esc(t.from_state || '')}</td><td>${esc(t.to_state)}</td><td>${esc(t.actor)}</td><td>${esc(t.reason)}</td></tr>`).join('')}</table>
          <h3>Agent runs</h3><table>${d.agentRuns.map((r) => `<tr><td>${esc(r.agent)}</td><td>${esc(r.model)}</td><td>${esc(r.status)}</td><td>${r.duration_ms} ms</td><td>${money(r.usd)}</td><td class="muted">${esc(r.error)}</td></tr>`).join('')}</table></div>
        <div data-pane="assets" hidden><table><tr><th>Asset</th><th>Kind</th><th>Provider</th><th>License</th><th>SHA-256</th></tr>${d.assets.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(x.kind)}</td><td>${esc(x.provider)}</td><td>${x.commercial_ok ? '✅' : '❌'} ${esc(x.license)}</td><td><code>${esc(x.sha256)}…</code></td></tr>`).join('')}</table></div>
      </div>
    </div>`;
  },

  async backlog() {
    const list = await api('/api/opportunities');
    return `<h1 class="page">Topic backlog</h1><p class="muted">Ranked by the Trend Intelligence agent. Trend claims without a source it actually retrieved are downgraded to evergreen automatically.</p>
    <div class="panel"><table><tr><th>Score</th><th>Topic</th><th>Kind</th><th>Category</th><th>Evidence</th><th>Status</th></tr>
    ${list.map((o) => `<tr><td><b>${o.total}</b></td><td>${esc(o.topic)}<br><small class="muted">${esc(o.angle)}</small></td><td>${esc(o.kind)}</td><td>${esc(o.category)}</td><td>${o.evidence.map((e) => `<a href="${esc(e.source_url)}" target="_blank" rel="noopener noreferrer">${esc(e.source_title || e.source_url)}</a>`).join('<br>') || '<span class="muted">none</span>'}</td><td>${esc(o.status)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Empty. Run research from the Overview.</td></tr>'}</table></div>`;
  },

  async agents() {
    const list = await api('/api/agents');
    return `<h1 class="page">Agents</h1><div class="panel"><table><tr><th>Agent</th><th>Kind</th><th>Responsibility</th><th>Model</th><th>Tools</th><th>Escalates to</th><th>Runs</th><th>Cost</th><th>Errors</th></tr>
    ${list.map((a) => `<tr><td><b>${esc(a.id)}</b></td><td>${esc(a.kind)}</td><td>${esc(a.does)}</td><td>${esc(a.model)}</td><td>${esc(a.tools.join(', ') || '-')}</td><td>${esc(a.escalates)}</td><td>${a.runs.n}</td><td>${money(a.runs.usd)}</td><td>${a.runs.errors || 0}</td></tr>`).join('')}</table></div>`;
  },

  async costs() {
    const c = await api('/api/costs');
    const t = (rows, cols) => `<table><tr>${cols.map((x) => `<th>${x}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map((x) => `<td>${x === 'usd' ? money(r[x]) : esc(r[x])}</td>`).join('')}</tr>`).join('') || '<tr><td class="muted">None yet</td></tr>'}</table>`;
    return `<h1 class="page">Costs</h1><div class="grid"><div class="tile"><div class="v">${money(c.today)}</div><div class="l">Today (limit ${money(c.limits.dailyUsd)})</div></div><div class="tile"><div class="v">${money(c.month)}</div><div class="l">This month (limit ${money(c.limits.monthlyUsd)})</div></div><div class="tile"><div class="v">${money(c.limits.perVideoUsd)}</div><div class="l">Per-video limit</div></div></div>
    <div class="grid" style="margin-top:1rem"><div class="panel"><h2>By agent (this month)</h2>${t(c.byAgent, ['agent', 'calls', 'usd'])}</div><div class="panel"><h2>By model</h2>${t(c.byModel, ['provider', 'model', 'usd'])}</div><div class="panel"><h2>By video</h2>${t(c.byEpisode, ['episode_id', 'usd'])}</div></div>
    <p class="muted">Local voice, graphics, music and rendering cost $0 in API fees; hosting is a fixed cost. Hard limits stop paid calls before they are made.</p>`;
  },

  async logs() {
    const l = await api('/api/logs');
    return `<h1 class="page">Logs &amp; failures</h1>
    <div class="panel"><h2>Failed and quarantined episodes</h2><table>${l.failures.map((e) => `<tr><td><a href="#episode/${e.id}">${e.id}</a></td><td>${esc(e.topic)}</td><td>${badge(e.state)}</td><td class="muted">${esc(e.state_reason)}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</table></div>
    <div class="panel"><h2>Dead-letter jobs</h2><table>${l.deadJobs.map((j) => `<tr><td>${j.id}</td><td>${esc(j.kind)}</td><td>${esc(j.episode_id || '')}</td><td class="muted">${esc(j.last_error)}</td><td>${can('editor') ? `<button data-act="jobretry" data-id="${j.id}">Retry</button>` : ''}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</table></div>
    <div class="panel"><h2>Agent activity</h2><table>${l.agentRuns.slice(0, 60).map((r) => `<tr><td>${new Date(r.at).toLocaleString()}</td><td>${esc(r.agent)}</td><td>${esc(r.episode_id || '')}</td><td>${esc(r.status)}</td><td>${r.duration_ms} ms</td><td>${money(r.usd)}</td><td class="muted">${esc(r.error)}</td></tr>`).join('')}</table></div>
    <div class="panel"><h2>Audit log</h2><table>${l.audit.slice(0, 100).map((a) => `<tr><td>${new Date(a.at).toLocaleString()}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.target)}</td></tr>`).join('')}</table></div>`;
  },

  async assets() {
    const list = await api('/api/assets');
    return `<h1 class="page">Assets</h1><p class="muted">Every file used in a video, with its source, license and checksum. Anything without a cleared license blocks publication.</p>
    <div class="panel"><table><tr><th>ID</th><th>Kind</th><th>Provider</th><th>License</th><th>Episodes</th><th>Cost</th><th>Created</th></tr>
    ${list.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(x.kind)}</td><td>${esc(x.provider)}</td><td>${x.commercial_ok ? '✅' : '❌'} ${esc(x.license)}</td><td>${esc(x.episodes || '')}</td><td>${money(x.cost_usd)}</td><td>${new Date(x.created_at).toLocaleDateString()}</td></tr>`).join('')}</table></div>`;
  },

  async accounts() {
    const a = await api('/api/accounts');
    const check = (k) => a.checks[k] ? (a.checks[k].ok ? `<span class="badge ok">OK ${new Date(a.checks[k].at).toLocaleString()}</span>` : `<span class="badge bad">${esc(a.checks[k].error)}</span>`) : '<span class="muted">never checked</span>';
    return `<h1 class="page">Connected accounts</h1>
    <div class="grid">
      <div class="panel"><h2>YouTube</h2><table>
        <tr><td>Enabled</td><td>${a.youtube.enabled ? 'yes' : 'no (YOUTUBE_ENABLED)'}</td></tr><tr><td>OAuth client</td><td>${a.youtube.clientConfigured ? 'configured' : 'missing'}</td></tr>
        <tr><td>Channel</td><td>${esc(a.youtube.channelId || 'not set (YOUTUBE_CHANNEL_ID)')}</td></tr><tr><td>Authorized</td><td>${a.youtube.connected ? `yes, ${new Date(a.youtube.updatedAt).toLocaleString()}` : 'no'}</td></tr>
        <tr><td>Connection check</td><td>${check('youtube_check')}</td></tr><tr><td>Private test upload</td><td>${check('private_upload_test')}</td></tr></table>
        ${can('admin') ? `<div class="row" style="margin-top:.6rem"><button data-act="yt-connect">Connect channel</button><button data-act="check" data-id="youtube">Check</button><button data-act="yt-test">Private test upload</button>${a.youtube.connected ? '<button data-act="disconnect" data-id="youtube">Disconnect</button>' : ''}</div>` : ''}
        <p class="muted">Uses the official YouTube Data API. It never creates a channel and refuses to run if the authorized channel differs from the configured one.</p></div>
      <div class="panel"><h2>Instagram</h2><table>
        <tr><td>Enabled</td><td>${a.instagram.enabled ? 'yes' : 'no (INSTAGRAM_ENABLED)'}</td></tr><tr><td>Account ID</td><td>${esc(a.instagram.userId || 'not set')}</td></tr>
        <tr><td>Token</td><td>${a.instagram.connected ? `saved ${new Date(a.instagram.updatedAt).toLocaleString()}${a.instagram.expiresAt ? `, expires ${new Date(a.instagram.expiresAt).toLocaleDateString()}` : ''}` : 'none'}</td></tr>
        <tr><td>Public media URL</td><td>${esc(a.instagram.publicBaseUrl || 'not set (PUBLIC_BASE_URL, must be https)')}</td></tr><tr><td>Connection check</td><td>${check('instagram_check')}</td></tr></table>
        ${can('admin') ? `<form id="igToken" class="row" style="margin-top:.6rem"><input name="accessToken" type="password" placeholder="Long-lived access token" autocomplete="off" style="flex:1"><button>Save token</button></form><div class="row" style="margin-top:.5rem"><button data-act="check" data-id="instagram">Check</button>${a.instagram.connected ? '<button data-act="disconnect" data-id="instagram">Disconnect</button>' : ''}</div>` : ''}
        <p class="muted">Official Content Publishing API. Needs a professional account. If the account cannot publish through the API, the platform prepares a ready-to-post package instead.</p></div>
    </div>`;
  },

  async settings() {
    const s = await api('/api/settings');
    return `<h1 class="page">Settings</h1>
    <div class="panel"><h2>Operating mode</h2>
      <form id="modeForm"><div class="row">${s.modes.map((m) => `<label style="font-weight:400"><input type="radio" name="mode" value="${m}" ${s.mode === m ? 'checked' : ''} style="width:auto;display:inline"> ${m === 'manual' ? '<b>Manual</b>: an editor runs each stage' : m === 'semi' ? '<b>Semi-autonomous</b>: production is automatic, publishing needs approval' : '<b>Fully autonomous</b>: publishes after automated gates'}</label>`).join('')}</div>
      <label>To enable fully autonomous publishing, type ENABLE AUTONOMOUS PUBLISHING <input name="confirm" autocomplete="off"></label>
      <button ${can('admin') ? '' : 'disabled'}>Save mode</button></form>
      <h3>Production readiness</h3><ul class="checklist">${s.readiness.items.map((i) => `<li>${i.ok ? '✅' : '⬜'} ${esc(i.label)}</li>`).join('')}</ul></div>
    <div class="panel"><h2>Budget (hard limits, USD)</h2><form id="budgetForm" class="row">
      <label>Daily <input name="dailyUsd" type="number" step="0.01" min="0" value="${s.budget.dailyUsd}"></label>
      <label>Monthly <input name="monthlyUsd" type="number" step="0.01" min="0" value="${s.budget.monthlyUsd}"></label>
      <label>Per video <input name="perVideoUsd" type="number" step="0.01" min="0" value="${s.budget.perVideoUsd}"></label>
      <button ${can('admin') ? '' : 'disabled'}>Save budget</button></form></div>
    <div class="panel"><h2>Brand</h2><form id="brandForm"><div class="row">
      ${Object.entries(s.brand.colors).map(([k, v]) => `<label style="width:130px">${esc(k)} <input name="color_${k}" type="color" value="${esc(v)}"></label>`).join('')}</div>
      <label>Teacher name <input name="teacher" value="${esc(s.brand.characters.teacher.name)}"></label>
      <label>Student name <input name="student" value="${esc(s.brand.characters.student.name)}"></label>
      <label>Call to action <input name="defaultCta" value="${esc(s.brand.defaultCta)}"></label>
      <label>Pronunciations (one per line: TERM = how to say it)<textarea name="pron" rows="6">${esc(Object.entries(s.brand.pronunciations).map(([k, v]) => `${k} = ${v}`).join('\n'))}</textarea></label>
      <button ${can('admin') ? '' : 'disabled'}>Save brand</button></form></div>
    <div class="panel"><h2>Schedule</h2><p>Timezone <b>${esc(s.schedule.timezone)}</b> (daylight saving handled). Research ${esc(s.schedule.researchAt)} · daily brief ${esc(s.schedule.produceAt)} · publish slot ${esc(s.schedule.publishAt)} · metrics every ${s.schedule.analyticsEveryHours} h · weekly review on day ${s.schedule.weeklyReviewDay} · ${s.schedule.calendarDays}-day calendar · ${s.schedule.bufferDays}-day reserve. Change these with environment variables (see .env.example).</p></div>
    <div class="panel"><h2>Providers</h2><pre>${esc(JSON.stringify(s.providers, null, 2))}</pre></div>`;
  }
};

async function render() {
  const [route, query] = (location.hash.slice(1) || 'overview').split('?');
  const [name, id] = route.split('/');
  document.querySelectorAll('.side a').forEach((a) => a.toggleAttribute('aria-current', a.getAttribute('href') === `#${name === 'episode' ? 'episodes' : name}`));
  document.querySelectorAll('.side a[aria-current]').forEach((a) => a.setAttribute('aria-current', 'page'));
  const v = $('#view');
  try {
    v.innerHTML = await (name === 'episode' ? views.episode(id) : (views[name] || views.overview)(query || ''));
    refreshHeader().catch(() => {});
  } catch (err) { v.innerHTML = `<p class="error">${esc(err.message)}</p>`; }
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) {
    document.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t === b)));
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
    return;
  }
  const act = b.dataset.act;
  if (!act) return;
  const id = b.dataset.id;
  const run = async (path, body, msg) => { b.disabled = true; try { const r = await api(path, { method: 'POST', body }); toast(msg || 'Done'); await render(); return r; } catch (err) { toast(err.message); } finally { b.disabled = false; } };
  if (act === 'kill-on' && confirm('Stop all publishing now?')) await run('/api/kill-switch', { on: true }, 'Publishing stopped');
  if (act === 'kill-off' && confirm('Resume publishing?')) await run('/api/kill-switch', { on: false }, 'Publishing resumed');
  if (act === 'pause-on') await run('/api/pause', { on: true }, 'Production paused');
  if (act === 'pause-off') await run('/api/pause', { on: false }, 'Production resumed');
  if (act === 'research') await run('/api/research', null, 'Research finished');
  if (act === 'plan') await run('/api/plan', null, 'Calendar planned');
  if (act === 'reserve') await run('/api/reserve', null, 'Reserve topped up');
  if (act === 'daily') await run('/api/analytics/daily', null, 'Brief written');
  if (act === 'tick') { toast('Running… rendering can take a few minutes'); await run('/api/tick', null, 'Production step finished'); }
  if (act === 'advance') { toast('Running stage…'); await run(`/api/episodes/${id}/advance`, null, 'Stage finished'); }
  if (act === 'approve' && confirm('Approve this episode for publishing?')) await run(`/api/episodes/${id}/approve`, null, 'Approved');
  if (act === 'retry') await run(`/api/episodes/${id}/retry`, null, 'Retry queued');
  if (act === 'reject') { const reason = prompt('What should change?'); if (reason) await run(`/api/episodes/${id}/reject`, { reason }, 'Sent back for regeneration'); }
  if (act === 'cancel' && confirm('Cancel this episode?')) await run(`/api/episodes/${id}/reject`, { reason: 'Cancelled by editor', action: 'cancel' }, 'Cancelled');
  if (act === 'jobretry') await run(`/api/jobs/${id}/retry`, null, 'Job re-queued');
  if (act === 'check') await run(`/api/accounts/${id}/check`, null, 'Check finished');
  if (act === 'yt-test' && confirm('Upload the latest live, QA-passed video to YouTube as PRIVATE?')) await run('/api/accounts/youtube/test-upload', null, 'Private test upload finished');
  if (act === 'yt-connect') { try { const r = await api('/api/accounts/youtube/connect', { method: 'POST' }); location.href = r.url; } catch (err) { toast(err.message); } }
  if (act === 'disconnect' && confirm(`Disconnect ${id}?`)) { try { await api(`/api/accounts/${id}`, { method: 'DELETE' }); toast('Disconnected'); render(); } catch (err) { toast(err.message); } }
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (f.id === 'loginForm') return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f));
  try {
    if (f.id === 'filter') { location.hash = `episodes?${new URLSearchParams(Object.entries(data).filter(([, v]) => v))}`; return; }
    if (f.id === 'modeForm') await api('/api/mode', { method: 'POST', body: data });
    if (f.id === 'budgetForm') await api('/api/settings/budget', { method: 'PUT', body: data });
    if (f.id === 'igToken') await api('/api/accounts/instagram/token', { method: 'POST', body: data });
    if (f.id === 'brandForm') {
      const s = await api('/api/settings');
      const colors = Object.fromEntries(Object.entries(data).filter(([k]) => k.startsWith('color_')).map(([k, v]) => [k.slice(6), v]));
      const pronunciations = Object.fromEntries(data.pron.split('\n').map((l) => l.split('=').map((x) => x.trim())).filter(([k, v]) => k && v));
      await api('/api/settings/brand', { method: 'PUT', body: { colors, defaultCta: data.defaultCta, pronunciations,
        characters: { ...s.brand.characters, teacher: { ...s.brand.characters.teacher, name: data.teacher }, student: { ...s.brand.characters.student, name: data.student } } } });
    }
    toast('Saved');
    render();
  } catch (err) { toast(err.message); }
});

async function start() {
  $('#login').hidden = true; $('#shell').hidden = false;
  $('#who').textContent = `${me.email} (${me.role})`;
  render();
}
window.addEventListener('hashchange', () => me && render());
fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then((u) => { if (u) { me = u; start(); } else showLogin(); });
