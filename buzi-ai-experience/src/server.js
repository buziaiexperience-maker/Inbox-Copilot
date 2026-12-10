import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFactory } from './factory.js';
import { auth } from './auth.js';
import { audit, log } from './lib/log.js';
import { randomId } from './lib/crypto.js';
import { verifyMediaSignature } from './publish/index.js';
import { youtubeAuthUrl, youtubeExchangeCode } from './publish/youtube.js';
import { AGENTS } from './agents/index.js';
import { DEFAULT_BRAND } from './brand.js';
import { MODES } from './workflow/orchestrator.js';
import { startScheduler } from './scheduler.js';
import { zonedDate, addDays } from './lib/time.js';
import { llmCost } from './cost.js';
import * as studio from './studio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_FILES = new Set(['instagram_reel.mp4', 'cover.jpg']);
const PREVIEW = /^(master|clean|youtube_short|instagram_reel)\.mp4$|^(cover|thumbnail)\.jpg$|^captions\.(srt|vtt)$|^(script|manifest)\.json$|^(script|production-report)\.md$/;

export function createApp(factory = createFactory()) {
  const { db, cfg, orchestrator: o, publisher, costs, creds } = factory;
  const a = auth(db, cfg);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '200kb' }));
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; frame-ancestors 'none'"
    });
    if (cfg.env === 'production') res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => {
    const status = err.status || (err.code === 'BAD_TRANSITION' ? 409 : err.code === 'KILL_SWITCH' ? 423 : err.code === 'BUDGET_EXCEEDED' ? 402 : 500);
    if (status >= 500) log('error', 'request failed', { path: req.path, error: err.message });
    res.status(status).json({ error: status >= 500 ? `Server error: ${err.message}` : err.message });
  });
  const viewer = a.require('viewer'), editor = a.require('editor'), admin = a.require('admin');

  // ---------- public ----------
  app.get('/healthz', (req, res) => {
    try { db.get('SELECT 1 AS ok'); res.json({ ok: true, env: cfg.env }); } catch { res.status(503).json({ ok: false }); }
  });
  app.get('/', (req, res) => res.redirect('/admin/'));
  app.use('/admin', express.static(path.join(here, '..', 'public', 'admin')));

  // Signed, expiring links that Meta's servers use to fetch an approved Reel and its cover.
  app.get('/public-media/:episode/:file', (req, res) => {
    const { episode, file } = req.params;
    if (!PUBLIC_FILES.has(file) || !/^BUZI-[\w-]+$/.test(episode) || !verifyMediaSignature(factory.mediaSecret, episode, file, req.query.exp, req.query.sig)) return res.status(404).end();
    const ep = o.get(episode);
    if (!ep || !['APPROVED', 'SCHEDULED', 'PUBLISHED', 'VERIFIED'].includes(ep.state)) return res.status(404).end();
    res.sendFile(path.join(cfg.mediaDir, episode, file));
  });

  // ---------- auth ----------
  app.post('/api/login', (req, res) => {
    const r = a.login(req, res, req.body?.email, req.body?.password);
    res.status(r.ok ? 200 : r.status).json(r.ok ? { user: r.user } : { error: r.error });
  });
  app.post('/api/logout', (req, res) => { a.logout(res); res.json({ ok: true }); });
  app.get('/api/me', (req, res) => { const u = a.user(req); res.status(u ? 200 : 401).json(u ? { email: u.email, role: u.role } : { error: 'Not signed in' }); });

  // ---------- overview ----------
  app.get('/api/status', viewer, (req, res) => res.json({
    ...o.status(), env: cfg.env, timezone: cfg.timezone, llm: { provider: cfg.llm.provider, creative: cfg.llm.creativeModel, routine: cfg.llm.routineModel },
    tts: cfg.tts.provider, platforms: publisher.adapterStatus(), costs: { today: costs.spent.day(), month: costs.spent.month(), limits: costs.limits() },
    daily: db.getSetting('daily_summary', null), weekly: db.getSetting('weekly_review', null), scheduler: { enabled: cfg.scheduler.enabled, last: db.getSetting('scheduler_last', {}) }
  }));
  app.get('/api/agents', viewer, (req, res) => res.json(Object.entries(AGENTS).map(([id, x]) => ({
    id, kind: x.kind, does: x.does, tools: x.tools || [], escalates: x.escalates,
    model: x.kind === 'service' ? 'deterministic' : (x.tier === 'routine' ? cfg.llm.routineModel : cfg.llm.creativeModel),
    runs: db.get("SELECT COUNT(*) AS n, ROUND(COALESCE(SUM(usd),0),4) AS usd, SUM(status = 'error') AS errors, MAX(at) AS last FROM agent_runs WHERE agent = ?", id)
  }))));

  // ---------- episodes & calendar ----------
  app.get('/api/episodes', viewer, (req, res) => {
    const where = [], args = [];
    if (req.query.state) { where.push('e.state = ?'); args.push(req.query.state); }
    if (req.query.q) { where.push('(e.topic LIKE ? OR e.id IN (SELECT episode_id FROM artifacts WHERE kind = \'script\' AND data LIKE ?))'); args.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    res.json(db.all(`SELECT e.id, e.topic, e.category, e.audience, e.state, e.state_reason, e.publish_date, e.episode_number, e.evergreen, e.regenerations, e.updated_at, s.name AS series_name,
      (SELECT ROUND(COALESCE(SUM(usd),0),4) FROM costs c WHERE c.episode_id = e.id) AS cost
      FROM episodes e LEFT JOIN series s ON s.id = e.series_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY COALESCE(e.publish_date, '9999') , e.created_at DESC LIMIT 300`, ...args));
  });
  app.get('/api/episodes/:id', viewer, (req, res) => {
    const ep = o.get(req.params.id);
    if (!ep) return res.status(404).json({ error: 'Not found' });
    const kinds = ['plan', 'research', 'comedy', 'script', 'factcheck', 'storyboard', 'promotion', 'render', 'qa', 'feedback'];
    res.json({
      episode: ep, artifacts: Object.fromEntries(kinds.map((k) => [k, o.artifact(ep.id, k)])),
      transitions: db.all('SELECT * FROM transitions WHERE episode_id = ? ORDER BY id', ep.id),
      publications: publisher.rows(ep.id), costs: db.all('SELECT agent, model, usd, at FROM costs WHERE episode_id = ? ORDER BY at', ep.id),
      agentRuns: db.all('SELECT * FROM agent_runs WHERE episode_id = ? ORDER BY id', ep.id),
      assets: factory.assets.forEpisode(ep.id).map((x) => ({ id: x.id, kind: x.kind, provider: x.provider, license: x.license, commercial_ok: x.commercial_ok, sha256: x.sha256.slice(0, 12) })),
      metrics: db.all('SELECT platform, collected_at, data FROM metrics WHERE episode_id = ? ORDER BY id DESC LIMIT 10', ep.id)
    });
  });
  app.get('/api/calendar', viewer, (req, res) => {
    const start = zonedDate(new Date(), cfg.timezone);
    const days = [];
    for (let i = -3; i <= cfg.scheduler.calendarDays; i++) {
      const d = addDays(start, i);
      days.push({ date: d, episodes: db.all('SELECT e.id, e.topic, e.state, e.evergreen, s.name AS series_name FROM episodes e LEFT JOIN series s ON s.id = e.series_id WHERE publish_date = ?', d) });
    }
    res.json({ today: start, days, reserve: db.all("SELECT id, topic, state FROM episodes WHERE evergreen = 1 AND publish_date IS NULL AND state NOT IN ('CANCELLED') ORDER BY created_at") });
  });
  app.get('/api/opportunities', viewer, (req, res) => res.json(db.all('SELECT * FROM opportunities ORDER BY status = \'open\' DESC, total DESC LIMIT 100').map((r) => ({ ...r, scores: JSON.parse(r.scores), evidence: JSON.parse(r.evidence) }))));

  const act = (fn) => wrap(async (req, res) => res.json(await fn(req)));
  app.post('/api/episodes/:id/advance', editor, act((req) => o.runStage(req.params.id, req.user.email)));
  app.post('/api/episodes/:id/approve', editor, act((req) => o.approve(req.params.id, req.user.email)));
  app.post('/api/episodes/:id/reject', editor, act((req) => o.reject(req.params.id, req.user.email, { reason: String(req.body?.reason || 'No reason given').slice(0, 1000), action: req.body?.action === 'cancel' ? 'cancel' : 'regenerate' })));
  app.post('/api/episodes/:id/retry', editor, act((req) => o.retry(req.params.id, req.user.email)));
  app.post('/api/episodes/:id/date', editor, act((req) => {
    const d = req.body?.date;
    if (d !== null && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw Object.assign(new Error('Date must be YYYY-MM-DD or null'), { status: 400 });
    db.run('UPDATE episodes SET publish_date = ? WHERE id = ?', d, req.params.id);
    audit(db, req.user.email, 'episode.date', req.params.id, { date: d });
    return o.get(req.params.id);
  }));
  app.post('/api/research', editor, act((req) => o.research(req.user.email)));
  app.post('/api/plan', editor, act((req) => o.planCalendar(req.user.email)));
  app.post('/api/reserve', editor, act(() => ({ created: o.ensureReserve() })));
  app.post('/api/tick', editor, act(() => o.tick()));
  app.post('/api/analytics/collect', editor, act(() => factory.analytics.collect()));
  app.post('/api/analytics/weekly', editor, act((req) => factory.analytics.weeklyReview(req.user.email)));
  app.post('/api/analytics/daily', editor, act(() => factory.analytics.dailySummary()));

  // ---------- controls ----------
  app.post('/api/kill-switch', editor, act((req) => {
    const on = Boolean(req.body?.on);
    // Anyone with editor rights can stop publishing; only an admin can resume it.
    if (!on && req.user.role !== 'admin') throw Object.assign(new Error('Only an administrator can resume publishing'), { status: 403 });
    db.setSetting('kill_switch', on);
    audit(db, req.user.email, on ? 'kill_switch.on' : 'kill_switch.off');
    return { killSwitch: on };
  }));
  app.post('/api/pause', editor, act((req) => { db.setSetting('paused', Boolean(req.body?.on)); audit(db, req.user.email, req.body?.on ? 'production.paused' : 'production.resumed'); return { paused: Boolean(req.body?.on) }; }));
  app.post('/api/mode', admin, act((req) => { o.setMode(req.body?.mode, req.user.email, req.body?.confirm || ''); return { mode: o.mode() }; }));
  app.get('/api/settings', viewer, (req, res) => res.json({
    mode: o.mode(), modes: MODES, readiness: o.readiness(), budget: costs.limits(), brand: factory.brand(), defaults: DEFAULT_BRAND,
    schedule: { timezone: cfg.timezone, ...cfg.scheduler }, providers: { llm: cfg.llm, tts: cfg.tts.provider, render: { preset: cfg.render.preset, crf: cfg.render.crf } }
  }));
  app.put('/api/settings/budget', admin, act((req) => {
    const b = {};
    for (const k of ['dailyUsd', 'monthlyUsd', 'perVideoUsd']) if (req.body?.[k] !== undefined) {
      const v = Number(req.body[k]);
      if (!Number.isFinite(v) || v < 0 || v > 100000) throw Object.assign(new Error(`${k} must be a number between 0 and 100000`), { status: 400 });
      b[k] = v;
    }
    db.setSetting('budget', { ...(db.getSetting('budget') || {}), ...b });
    audit(db, req.user.email, 'budget.set', '', b);
    return costs.limits();
  }));
  app.put('/api/settings/brand', admin, act((req) => {
    const allowed = ['name', 'handle', 'tagline', 'colors', 'characters', 'captions', 'pronunciations', 'defaultCta', 'defaultHashtags'];
    const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));
    if (patch.colors && Object.values(patch.colors).some((c) => !/^#[0-9a-fA-F]{6}$/.test(c))) throw Object.assign(new Error('Colors must be #RRGGBB'), { status: 400 });
    db.setSetting('brand', { ...(db.getSetting('brand') || {}), ...patch });
    audit(db, req.user.email, 'brand.set', '', { keys: Object.keys(patch) });
    return factory.brand();
  }));

  // ---------- costs, logs, assets ----------
  app.get('/api/costs', viewer, (req, res) => res.json(costs.summary()));
  app.get('/api/logs', viewer, (req, res) => res.json({
    audit: db.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200'),
    agentRuns: db.all('SELECT * FROM agent_runs ORDER BY id DESC LIMIT 200'),
    deadJobs: o.queue.dead(), jobs: o.queue.stats(),
    failures: db.all("SELECT id, topic, state, state_reason, updated_at FROM episodes WHERE state IN ('FAILED','QUARANTINED') ORDER BY updated_at DESC")
  }));
  app.post('/api/jobs/:id/retry', editor, act((req) => { o.queue.retryDead(Number(req.params.id)); audit(db, req.user.email, 'job.retry', req.params.id); return { ok: true }; }));
  app.get('/api/assets', viewer, (req, res) => res.json(factory.assets.list().map((x) => ({ ...x, path: path.relative(cfg.mediaDir, x.path) }))));
  app.get('/media/:episode/:file', viewer, (req, res) => {
    const { episode, file } = req.params;
    if (!/^BUZI-[\w-]+$/.test(episode) || !PREVIEW.test(file)) return res.status(404).end();
    const p = path.join(cfg.mediaDir, episode, file);
    if (!fs.existsSync(p)) return res.status(404).end();
    res.sendFile(p);
  });

  // ---------- connected accounts ----------
  app.get('/api/accounts', viewer, (req, res) => res.json({
    youtube: { enabled: cfg.youtube.enabled, clientConfigured: Boolean(cfg.youtube.clientId && cfg.youtube.clientSecret), connected: creds.has('youtube_oauth'), updatedAt: creds.updatedAt('youtube_oauth'), channelId: cfg.youtube.channelId || null },
    instagram: { enabled: cfg.instagram.enabled, userId: cfg.instagram.userId || null, connected: creds.has('instagram_token'), updatedAt: creds.updatedAt('instagram_token'), publicBaseUrl: cfg.publicBaseUrl || null, expiresAt: creds.has('instagram_token') ? creds.get('instagram_token').expires_at || null : null },
    checks: db.getSetting('integration_checks', {})
  }));
  app.post('/api/accounts/youtube/connect', admin, act((req) => {
    if (!cfg.youtube.clientId || !cfg.publicBaseUrl) throw Object.assign(new Error('Set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and PUBLIC_BASE_URL first'), { status: 400 });
    const state = randomId(16);
    db.setSetting('oauth_state', { state, exp: Date.now() + 10 * 60_000, by: req.user.email });
    return { url: youtubeAuthUrl(cfg, `${cfg.publicBaseUrl}/oauth/youtube/callback`, state) };
  }));
  app.get('/oauth/youtube/callback', wrap(async (req, res) => {
    const st = db.getSetting('oauth_state', null);
    const u = a.user(req);
    if (!u || u.role !== 'admin' || !st || st.state !== req.query.state || st.exp < Date.now()) return res.status(400).send('Invalid or expired authorization request.');
    db.setSetting('oauth_state', null);
    const tokens = await youtubeExchangeCode(cfg, String(req.query.code || ''), `${cfg.publicBaseUrl}/oauth/youtube/callback`);
    creds.set('youtube_oauth', tokens);
    audit(db, u.email, 'youtube.connected');
    res.redirect('/admin/#accounts');
  }));
  app.post('/api/accounts/instagram/token', admin, act((req) => {
    const t = String(req.body?.accessToken || '');
    if (t.length < 20) throw Object.assign(new Error('Paste a valid long-lived access token'), { status: 400 });
    creds.set('instagram_token', { access_token: t, expires_at: req.body?.expiresAt ? Number(req.body.expiresAt) : null });
    audit(db, req.user.email, 'instagram.token_saved');
    return { ok: true };
  }));
  app.delete('/api/accounts/:platform', admin, act((req) => {
    const name = { youtube: 'youtube_oauth', instagram: 'instagram_token' }[req.params.platform];
    if (!name) throw Object.assign(new Error('Unknown platform'), { status: 404 });
    creds.remove(name);
    audit(db, req.user.email, `${req.params.platform}.disconnected`);
    return { ok: true };
  }));
  app.post('/api/accounts/:platform/check', admin, act(async (req) => {
    const ad = factory.adapters[req.params.platform];
    if (!ad) throw Object.assign(new Error('Unknown platform'), { status: 404 });
    const checks = db.getSetting('integration_checks', {});
    try {
      const r = await ad.check();
      checks[`${req.params.platform}_check`] = { ok: true, at: new Date().toISOString(), live: ad.live !== false, detail: r };
    } catch (err) {
      checks[`${req.params.platform}_check`] = { ok: false, at: new Date().toISOString(), error: err.message };
    }
    db.setSetting('integration_checks', checks);
    return checks[`${req.params.platform}_check`];
  }));
  /** Uploads a QA-passed live video to YouTube as PRIVATE and confirms the platform processed it. */
  app.post('/api/accounts/youtube/test-upload', admin, act(async (req) => {
    const ad = factory.adapters.youtube;
    if (!ad.configured() || ad.live === false) throw Object.assign(new Error('Connect a real YouTube channel first'), { status: 409 });
    const ep = db.get("SELECT e.id FROM episodes e JOIN artifacts a ON a.episode_id = e.id AND a.kind = 'qa' WHERE json_extract(a.data, '$.passed') = 1 AND json_extract(a.data, '$.contentMode') = 'live' ORDER BY a.id DESC LIMIT 1");
    if (!ep) throw Object.assign(new Error('Produce one episode with live AI that passes QA first'), { status: 409 });
    const files = o.artifact(ep.id, 'render').files;
    const r = await ad.upload({ file: path.join(cfg.mediaDir, files.youtube_short), title: `[TEST] ${ep.id}`, description: 'Private integration test upload.', tags: [], marker: `[TEST-${ep.id}-${Date.now()}]`, privacy: 'private' });
    const s = await ad.status(r.remoteId);
    const checks = db.getSetting('integration_checks', {});
    checks.private_upload_test = { ok: s.exists && s.privacyStatus === 'private', at: new Date().toISOString(), videoId: r.remoteId, status: s };
    db.setSetting('integration_checks', checks);
    audit(db, req.user.email, 'youtube.test_upload', r.remoteId, s);
    return checks.private_upload_test;
  }));

  // ---------- studio (ad-hoc script writer), behind login and the budget ----------
  app.use('/studio', viewer, express.static(path.join(here, '..', 'public', 'studio')));
  app.get('/studio/api/config', viewer, (req, res) => res.json({
    live: studio.liveAvailable(), lengths: Object.fromEntries(Object.entries(studio.LENGTHS).map(([k, v]) => [k, v.label])),
    audiences: studio.AUDIENCES, humor: studio.HUMOR, teacher: studio.DEFAULT_TEACHER, student: studio.DEFAULT_STUDENT
  }));
  app.post('/studio/api/generate', editor, wrap(async (req, res) => {
    if (studio.liveAvailable()) costs.assertCanSpend(0.3);
    const out = await studio.generateScript(studio.parseRequest(req.body));
    if (out.usage) costs.record({ agent: 'studio', provider: 'anthropic', model: out.model, operation: 'messages', units: out.usage, usd: llmCost(out.model, out.usage) });
    res.json(out);
  }));

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const factory = createFactory();
  const app = createApp(factory);
  app.listen(factory.cfg.port, () => log('info', 'Buzi AI Experience factory started', { port: factory.cfg.port, env: factory.cfg.env, llm: factory.cfg.llm.provider, mode: factory.orchestrator.mode() }));
  if (factory.cfg.scheduler.enabled) startScheduler(factory);
  else log('info', 'scheduler disabled (set SCHEDULER_ENABLED=1 to run the daily schedule)');
}
