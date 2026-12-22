// HTTP API + static UI. Exported as createApp() so tests can drive it without a port.
import express from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, config, aiAvailable } from './config.js';
import { all, one, insert, update, run, J, now, getSettings, saveSetting, DEFAULT_SETTINGS } from './db.js';
import { hashPassword, verifyPassword, signSession, verifySession, rateLimiter, persistentRateLimiter, hitCount, recordHit, clearHits, accountBucket, decrypt, emailHash, isEmail } from './security.js';
import { INDUSTRIES, SIZE_BANDS, industryLabel } from './industries.js';
import { SIGNAL_TYPES, CATEGORY_LABELS, recordSignal } from './signals.js';
import { STAGES, moveStage, forecast, logActivity, applyEvent } from './pipeline.js';
import { RADIUS_OPTIONS, resolveZip } from './geo.js';
import { rescoreLead, rescoreAll } from './scoring.js';
import { discover, providerStatus, processLead, addContact, ingestRecord } from './discovery.js';
import { enrichBusiness } from './enrich.js';
import { draftOutreach, getOutreach, editOutreach, approveOutreach, rejectOutreach, markSent, recordResponse, unsubscribe, suppress, complianceCheck } from './outreach.js';
import { AGENTS, runAgent, bookMeeting } from './agents.js';
import { dashboard, geoIntel, activityFeed, agentPerformance } from './analytics.js';
import { ask, confirmAction, searchLeads, weeklyReport } from './assistant.js';
import { submitInbound, chatTurn, landingContent, priceEstimate } from './inbound.js';
import { abResults, insights, invalidateLearning } from './learning.js';
import { startScheduler } from './scheduler.js';
import { slaQueue, slaStats, markResponded, checkSlas, CHANNELS, BUCKETS } from './sla.js';
import { handleEmailEvent, verifySvix, sendingHealth, domainHealth, resumeSending, pauseSending, effectiveDailyCap, verifyContact, verifyStaleContacts, checkCircuit } from './deliverability.js';
import { qualityReport, qualityScore, markClosed, reopenBusiness } from './dataquality.js';
import { erasePerson } from './privacy.js';
import { mcpRoutes, createToken, listTokens, revokeToken } from './mcp.js';
import { setupStatus } from './golive.js';
import { today } from './today.js';
import { LOST_REASONS, DIMENSIONS, calibration, attribution, lostReasons, stageFlow, modelStatus, trainModel } from './revenue.js';

const ROLES = ['viewer', 'rep', 'manager', 'admin'];
const atLeast = (role) => (req, res, next) => (ROLES.indexOf(req.user?.role) >= ROLES.indexOf(role) ? next() : res.status(403).json({ error: `Requires ${role} role` }));
const h = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  const status = e.status || (/not found/i.test(e.message) ? 404 : /requires|cannot approve|role/i.test(e.message) ? 403 : 400);
  if (status >= 500 || !e.status) console.warn(`[api] ${req.method} ${req.path}: ${e.message}`);
  res.status(status).json({ error: e.message });
});
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cookie = (req, name) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === name)?.[1];

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Keep the raw body for webhook signature checks.
  app.use(compression());
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { if (req.url.startsWith('/webhooks/')) req.rawBody = buf.toString('utf8'); } }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  // Content-Security-Policy: only our own scripts (plus the one inline theme snippet in index.html,
  // allowed by its hash), our own API, and OpenStreetMap map tiles. Inline styles are still used.
  const indexSrc = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const inlineHashes = [...indexSrc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, js]) => `'sha256-${crypto.createHash('sha256').update(js).digest('base64')}'`);
  const csp = (frameAncestors) => [
    "default-src 'self'", `script-src 'self' ${inlineHashes.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org", "font-src 'self' data:", "connect-src 'self'",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", `frame-ancestors ${frameAncestors}`
  ].join('; ');
  const CSP_PAGE = csp("'none'"), CSP_LANDING = csp("'self'");
  app.use((req, res, next) => {
    const landing = req.path.startsWith('/l/');
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': landing ? 'SAMEORIGIN' : 'DENY',
      'Content-Security-Policy': landing ? CSP_LANDING : CSP_PAGE });
    // HSTS only means something over HTTPS (Render terminates TLS and sets X-Forwarded-Proto).
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  app.get('/healthz', (_q, r) => r.json({ ok: true }));
  app.get('/api/public/info', (_q, r) => r.json({ demo: config.demo, demoLogin: config.demo && !config.adminPassword ? { email: config.adminEmail, password: 'demo' } : null }));

  // ---------- public: website widgets, landing pages, unsubscribe, webhooks ----------
  const publicLimit = persistentRateLimiter({ name: 'public', windowMs: 60e3, max: 20 });
  const cors = (req, res, next) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  };
  app.options('/api/public/*', cors);
  app.post('/api/public/inbound/:form', cors, publicLimit, h(async (req, res) => res.json(await submitInbound(req.params.form, req.body || {}, { referrer: req.get('referer'), ip: req.ip }))));
  app.post('/api/public/chat', cors, publicLimit, h(async (req, res) => res.json(await chatTurn(req.body || {}))));
  app.post('/api/public/estimate', cors, publicLimit, h(async (req, res) => res.json(priceEstimate(req.body || {}))));
  app.get('/embed.js', (_q, res) => res.type('application/javascript').sendFile(path.join(ROOT, 'public', 'embed.js')));
  app.get('/l/:industry/:zip', h(async (req, res) => res.type('html').send(landingPage(await landingContent(req.params.industry, req.params.zip)))));

  app.get('/u/:lead/:contact/:token', (req, res) => res.type('html').send(page('Unsubscribe', `<h1>Unsubscribe</h1><p>Click below to stop all further emails from ${esc(getSettings().company.name)}.</p>
    <form method="post"><button>Unsubscribe me</button></form>`)));
  app.post('/u/:lead/:contact/:token', (req, res) => {
    const ok = unsubscribe(Number(req.params.lead), Number(req.params.contact), req.params.token);
    res.status(ok ? 200 : 400).type('html').send(page('Unsubscribe', ok ? '<h1>You’re unsubscribed</h1><p>You won’t receive further emails from us. Sorry for the bother.</p>' : '<h1>Link not valid</h1><p>Reply to the email with “unsubscribe” and we’ll remove you.</p>'));
  });

  // ---------- Claude connector (remote MCP server, bearer personal access tokens) ----------
  mcpRoutes(app);

  const apiKey = (req, res, next) => (config.ingestApiKey && req.get('x-api-key') && crypto.timingSafeEqual(Buffer.from(crypto.createHash('sha256').update(req.get('x-api-key')).digest()), Buffer.from(crypto.createHash('sha256').update(config.ingestApiKey).digest())) ? next() : res.status(401).json({ error: 'Invalid or missing x-api-key' }));
  // n8n / Clay / Zapier push: businesses and signals with sources.
  app.post('/webhooks/signals', apiKey, h(async (req, res) => {
    const items = Array.isArray(req.body) ? req.body : [req.body];
    const out = [];
    for (const it of items.slice(0, 200)) {
      if (!it.business?.name || !Array.isArray(it.signals)) { out.push({ error: 'business.name and signals[] required' }); continue; }
      const loc = it.business.lat == null && it.business.zip ? await resolveZip(it.business.zip) : null;
      const r = ingestRecord({ ...it.business, lat: it.business.lat ?? loc?.lat, lng: it.business.lng ?? loc?.lng, source: it.source || 'webhook', externalId: it.business.externalId, signals: it.signals.map((s) => ({ ...s, source: s.source || it.source || 'webhook' })), contacts: [] }, { leadSource: it.source || 'webhook' });
      if (!r) { out.push({ error: 'Could not ingest (needs name + location)' }); continue; }
      if (r.created) await processLead(r.leadId); else rescoreLead(r.leadId);
      out.push({ leadId: r.leadId, created: r.created });
    }
    insert('audit_log', { action: 'webhook.signals', detail: { count: out.length }, ip: req.ip });
    res.json(out);
  }));
  app.post('/webhooks/email-reply', apiKey, h(async (req, res) => {
    const { outreachId, fromEmail, text } = req.body || {};
    let id = outreachId;
    if (!id && isEmail(fromEmail)) id = one(`SELECT o.id FROM outreach o JOIN contacts c ON c.id = o.contact_id WHERE c.email_hash = ? AND o.status = 'sent' ORDER BY o.sent_at DESC`, emailHash(fromEmail))?.id;
    if (!id) return res.status(404).json({ error: 'No matching sent outreach' });
    res.json(await recordResponse(id, String(text || ''), { actor: 'webhook' }));
  }));
  // Delivery events: Resend webhooks (Svix-signed with RESEND_WEBHOOK_SECRET) or the generic
  // format { event: bounce|complaint|delivered, providerRef|email, bounceType: hard|soft } with x-api-key.
  app.post('/webhooks/email-events', h(async (req, res) => {
    const signed = config.resendWebhookSecret && verifySvix(req.rawBody || '', req.headers, config.resendWebhookSecret);
    const keyed = config.ingestApiKey && req.get('x-api-key') && crypto.timingSafeEqual(crypto.createHash('sha256').update(req.get('x-api-key')).digest(), crypto.createHash('sha256').update(config.ingestApiKey).digest());
    if (!signed && !keyed) return res.status(401).json({ error: 'Invalid signature or x-api-key' });
    const events = Array.isArray(req.body) ? req.body.slice(0, 500) : [req.body];
    const results = events.map((e) => handleEmailEvent(e, { applyEvent, logActivity, suppress }));
    res.json(results.length === 1 ? results[0] : results);
  }));
  app.post('/webhooks/booking', apiKey, h(async (req, res) => {
    const { email, at, name, business } = req.body || {};
    const c = isEmail(email) && one('SELECT business_id FROM contacts WHERE email_hash = ?', emailHash(email));
    if (c) { const l = one('SELECT id FROM leads WHERE business_id = ?', c.business_id); return res.json({ leadId: l.id, score: bookMeeting(l.id, { at, actor: 'calendar', source: 'Calendar booking webhook' }) }); }
    res.json(await submitInbound('booking', { email, name, business, meetingAt: at, consent: true }));
  }));

  // ---------- auth ----------
  // Two limits: per address (10 tries / 15 min) and per account (10 failures / 15 min from any
  // address). The account limit applies to unknown emails too, so it reveals nothing.
  const LOGIN_WINDOW = 15 * 60e3, ACCOUNT_MAX_FAILURES = 10;
  const loginLimit = persistentRateLimiter({ name: 'login-ip', windowMs: LOGIN_WINDOW, max: 10 });
  app.post('/api/auth/login', loginLimit, (req, res) => {
    const { email, password } = req.body || {};
    const acct = accountBucket(String(email || ''));
    if (hitCount(acct, LOGIN_WINDOW) >= ACCOUNT_MAX_FAILURES) {
      insert('audit_log', { action: 'auth.login_locked', detail: { email: String(email || '').slice(0, 100) }, ip: req.ip });
      res.set('Retry-After', Math.ceil(LOGIN_WINDOW / 1000));
      return res.status(429).json({ error: 'Too many failed sign-ins for this account. Try again in 15 minutes.' });
    }
    const u = one('SELECT * FROM users WHERE email = ?', String(email || '').toLowerCase().trim());
    if (!u || u.disabled_at || !verifyPassword(String(password || ''), u.pw_hash)) {
      recordHit(acct);
      insert('audit_log', { action: 'auth.login_failed', detail: { email: String(email || '').slice(0, 100) }, ip: req.ip });
      return res.status(401).json({ error: 'Wrong email or password' });
    }
    clearHits(acct);
    const secure = req.secure ? '; Secure' : '';
    res.set('Set-Cookie', `sab=${signSession({ uid: u.id, sv: u.session_version || 0 })}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}`);
    insert('audit_log', { user_id: u.id, action: 'auth.login', ip: req.ip });
    res.json({ id: u.id, email: u.email, name: u.name, role: u.role });
  });
  // Logging out revokes this user's sessions everywhere (a copied cookie stops working too).
  app.post('/api/auth/logout', (req, res) => {
    const sess = verifySession(cookie(req, 'sab'));
    if (sess) run('UPDATE users SET session_version = session_version + 1 WHERE id = ? AND session_version = ?', sess.uid, sess.sv || 0);
    res.set('Set-Cookie', 'sab=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); res.json({ ok: true });
  });

  // Static files: index.html is never cached and points at content-hashed app.js/styles.css URLs,
  // which can then be cached for a year; vendor files (fixed versions) for a week.
  const pub = path.join(ROOT, 'public');
  const version = (f) => crypto.createHash('sha1').update(fs.readFileSync(path.join(pub, f))).digest('hex').slice(0, 10);
  const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8')
    .replace('href="/styles.css"', `href="/styles.css?v=${version('styles.css')}"`)
    .replace('src="/app.js"', `src="/app.js?v=${version('app.js')}"`);
  const sendIndex = (_q, res) => res.set('Cache-Control', 'no-cache').type('html').send(indexHtml);
  app.get(['/', '/index.html'], sendIndex);
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.query.v && /\.(js|css)$/.test(req.path)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
    else if (req.path.startsWith('/vendor/')) res.set('Cache-Control', 'public, max-age=604800');
    else if (/\.(js|css|html)$/.test(req.path)) res.set('Cache-Control', 'no-cache');
    next();
  });
  app.use(express.static(pub, { index: false, cacheControl: false }));
  app.use('/vendor/leaflet', express.static(path.join(ROOT, 'node_modules', 'leaflet', 'dist'), { cacheControl: false }));
  app.use('/vendor/leaflet.heat', express.static(path.join(ROOT, 'node_modules', 'leaflet.heat', 'dist'), { cacheControl: false }));

  // Everything under /api below requires a session.
  app.use('/api', (req, res, next) => {
    const s = verifySession(cookie(req, 'sab'));
    const row = s && one('SELECT id, email, name, role, disabled_at, session_version FROM users WHERE id = ?', s.uid);
    // Disabled users and revoked sessions (logout, password change, deactivation) are rejected.
    if (!row || row.disabled_at || (s.sv || 0) !== (row.session_version || 0)) return res.status(401).json({ error: 'Sign in required' });
    const u = { id: row.id, email: row.email, name: row.name, role: row.role };
    req.user = u;
    // CSRF: SameSite=Strict cookie + JSON-only mutations
    if (!['GET', 'HEAD'].includes(req.method) && !req.is('application/json') && Number(req.get('content-length') || 0) > 0) return res.status(415).json({ error: 'JSON required' });
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.on('finish', () => {
        if (res.statusCode < 400) insert('audit_log', { user_id: u.id, action: `${req.method} ${req.route?.path || req.path}`, entity: req.path.split('/')[1], entity_id: req.params?.id || req.path.split('/')[2] || null, detail: redact(req.body), ip: req.ip });
      });
    }
    next();
  });
  app.use('/api', rateLimiter({ windowMs: 60e3, max: 600, key: (req) => `u${req.user.id}` }));
  const aiLimit = rateLimiter({ windowMs: 60e3, max: 20, key: (req) => `ai${req.user.id}` });
  const rep = atLeast('rep'), mgr = atLeast('manager'), admin = atLeast('admin');

  app.get('/api/me', (req, res) => res.json(req.user));
  app.get('/api/meta', (_q, res) => res.json({
    demo: config.demo, ai: aiAvailable(), model: aiAvailable() ? config.anthropicModel : null,
    industries: INDUSTRIES.map((i) => ({ key: i.key, label: i.label, naics: i.naics, subs: Object.entries(i.subs).map(([k, s]) => ({ key: k, label: s.label, naics: s.naics })) })),
    stages: STAGES, lostReasons: LOST_REASONS, signalTypes: SIGNAL_TYPES, signalCategories: CATEGORY_LABELS, radiusOptions: RADIUS_OPTIONS, sizeBands: SIZE_BANDS,
    providers: providerStatus(), agents: Object.entries(AGENTS).map(([k, a]) => ({ key: k, label: a.label, does: a.does })),
    integrations: integrations(), roles: ROLES, tz: config.tz, thresholds: getSettings().scoring.thresholds
  }));

  // ---------- dashboards ----------
  app.get('/api/dashboard', (req, res) => res.json(dashboard(req.query)));
  app.get('/api/geo', (req, res) => res.json(geoIntel(req.query)));
  app.get('/api/activity', (req, res) => res.json(activityFeed(Math.min(100, Number(req.query.limit) || 30))));
  app.get('/api/insights', (_q, res) => res.json({ insights: insights(), ab: abResults() }));
  app.get('/api/report/weekly', (_q, res) => res.json(weeklyReport()));

  // ---------- leads ----------
  app.get('/api/leads', h(async (req, res) => {
    const q = req.query;
    // Filter the full match set first, then page — so text search and counts cover every lead.
    const r = await searchLeads({ industry: q.industry, zip: q.zip, radius_mi: q.radius, classes: q.class ? String(q.class).split(',') : undefined, min_score: q.minScore, stage: q.stage,
      signal_types: q.signal ? String(q.signal).split(',') : undefined, need_group: q.need, territory_id: q.territory, limit: 20000, max: 20000, sort: q.sort });
    if (q.q) { const t = String(q.q).toLowerCase(); r.leads = r.leads.filter((l) => `${l.name} ${l.city} ${l.zip} ${l.industry}`.toLowerCase().includes(t)); }
    if (q.demo === 'exclude') r.leads = r.leads.filter((l) => !l.is_demo);
    if (q.demo === 'only') r.leads = r.leads.filter((l) => l.is_demo);
    if (q.owner === 'me') r.leads = r.leads.filter((l) => l.owner_id === req.user.id);
    r.total = r.leads.length;
    r.leads = r.leads.slice(0, Math.min(1000, Number(q.limit) || 100));
    res.json(r);
  }));
  // Bulk actions from the Prospects list (up to 200 leads; 50 for AI drafts).
  app.post('/api/leads/bulk', rep, aiLimit, h(async (req, res) => {
    const { ids = [], action, params = {} } = req.body || {};
    let list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Boolean))].slice(0, 200);
    if (!list.length) throw new Error('Select at least one lead');
    if (!['draft', 'assign', 'stage', 'close'].includes(action)) throw new Error('Unknown bulk action');
    if (action === 'assign' && ROLES.indexOf(req.user.role) < ROLES.indexOf('manager')) throw Object.assign(new Error('Requires manager role'), { status: 403 });
    if (action === 'draft') list = list.slice(0, 50);
    const target = action === 'assign' ? one('SELECT id, email, name FROM users WHERE id = ? AND disabled_at IS NULL', params.userId) : null;
    if (action === 'assign' && !target) throw new Error('Choose who to assign to');
    const results = [];
    for (const id of list) {
      try {
        if (!one('SELECT 1 FROM leads WHERE id = ?', id)) throw new Error('Lead not found');
        if (action === 'draft') { const o = await draftOutreach(id, { actor: req.user.email }); results.push({ id, ok: o.status === 'pending_approval', status: o.status }); continue; }
        if (action === 'assign') { update('leads', id, { owner_id: target.id }); logActivity(id, 'assigned', `Assigned to ${target.name || target.email} by ${req.user.email}`, req.user.email); }
        if (action === 'stage') { moveStage(id, params.stage, { actor: req.user.email, reason: params.reason, reasonCode: params.reasonCode, value: params.value }); rescoreLead(id); }
        if (action === 'close') markClosed(one('SELECT business_id FROM leads WHERE id = ?', id).business_id, String(params.reason || 'Closed').slice(0, 200), req.user.email);
        results.push({ id, ok: true });
      } catch (e) { results.push({ id, ok: false, error: e.message }); }
    }
    if (action === 'stage') invalidateLearning();
    res.json({ done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results });
  }));
  app.get('/api/leads/:id', h((req, res) => {
    const l = one('SELECT * FROM leads WHERE id = ?', req.params.id);
    if (!l) throw Object.assign(new Error('Lead not found'), { status: 404 });
    const b = one('SELECT * FROM businesses WHERE id = ?', l.business_id);
    const reveal = ROLES.indexOf(req.user.role) >= ROLES.indexOf('rep');
    res.json({
      lead: { ...l, score_breakdown: J(l.score_breakdown, {}) },
      business: { ...b, tech: J(b.tech, {}), profile: J(b.profile, {}), sources: J(b.sources, []), external_ids: J(b.external_ids, {}), industryLabel: industryLabel(b.industry),
        quality: qualityScore(b, all('SELECT email_hash, verify_status FROM contacts WHERE business_id = ?', b.id)) },
      signals: all('SELECT * FROM signals WHERE business_id = ? ORDER BY observed_at DESC', b.id),
      contacts: all('SELECT * FROM contacts WHERE business_id = ?', b.id).map(({ email_enc, phone_enc, email_hash, ...c }) => ({ ...c, email: reveal ? decrypt(email_enc) : email_enc ? '•••' : null, phone: reveal ? decrypt(phone_enc) : null, suppressed: Boolean(email_hash && one('SELECT 1 FROM suppression WHERE email_hash = ?', email_hash)) })),
      activities: all('SELECT * FROM activities WHERE lead_id = ? ORDER BY at DESC, id DESC LIMIT 100', l.id),
      outreach: all('SELECT id FROM outreach WHERE lead_id = ? ORDER BY id DESC', l.id).map((o) => getOutreach(o.id)),
      sla: one(`SELECT r.*, u.name AS owner_name, u.email AS owner_email FROM response_slas r LEFT JOIN users u ON u.id = r.owner_id WHERE r.lead_id = ? AND r.status <> 'cancelled' ORDER BY r.id DESC`, l.id) || null,
      tasks: all('SELECT * FROM tasks WHERE lead_id = ? ORDER BY done_at IS NOT NULL, due_at', l.id),
      owner: l.owner_id ? one('SELECT id, name, email FROM users WHERE id = ?', l.owner_id) : null
    });
  }));
  app.patch('/api/leads/:id', rep, h((req, res) => {
    const { owner_id, value, next_action, next_action_due, stage_locked } = req.body || {};
    update('leads', req.params.id, { owner_id, value: value != null ? Number(value) : undefined, next_action, next_action_due, stage_locked: stage_locked != null ? (stage_locked ? 1 : 0) : undefined, updated_at: now() });
    res.json(one('SELECT * FROM leads WHERE id = ?', req.params.id));
  }));
  app.post('/api/leads/:id/stage', rep, h((req, res) => { const { stage, reason, reasonCode, value } = req.body || {}; const l = moveStage(Number(req.params.id), stage, { actor: req.user.email, reason, reasonCode, value }); invalidateLearning(); rescoreLead(l.id); res.json(l); }));
  app.post('/api/leads/:id/rescore', rep, h((req, res) => res.json(rescoreLead(Number(req.params.id)))));
  app.post('/api/leads/:id/enrich', rep, h(async (req, res) => { const l = one('SELECT business_id FROM leads WHERE id = ?', req.params.id); await enrichBusiness(l.business_id); res.json(rescoreLead(Number(req.params.id))); }));
  app.post('/api/leads/:id/outreach', rep, aiLimit, h(async (req, res) => res.json(await draftOutreach(Number(req.params.id), { campaignId: req.body?.campaignId || null, actor: req.user.email }))));
  app.post('/api/leads/:id/meeting', rep, h((req, res) => res.json(bookMeeting(Number(req.params.id), { at: req.body?.at || now(), actor: req.user.email }))));
  app.post('/api/leads/:id/signals', rep, h((req, res) => {
    const l = one('SELECT * FROM leads WHERE id = ?', req.params.id);
    const { type, title, detail, source, sourceUrl, observedAt, confidence } = req.body || {};
    if (!source) throw new Error('A source reference is required for every signal');
    const r = recordSignal(l.business_id, { type, title, detail, source: `${source} (added by ${req.user.email})`, sourceUrl, observedAt, confidence, verification: SIGNAL_TYPES[type]?.category === 'inferred_need' ? 'inferred' : 'reported' });
    logActivity(l.id, 'signal_added', `${SIGNAL_TYPES[type].label}: ${title || detail || ''}`, req.user.email);
    res.json({ ...r, score: rescoreLead(l.id) });
  }));
  app.post('/api/leads/:id/contacts', rep, h((req, res) => {
    const l = one('SELECT * FROM leads WHERE id = ?', req.params.id);
    const { name, title, email, phone, source } = req.body || {};
    if (!source) throw new Error('Record where this contact came from (lawful source)');
    if (email && !isEmail(email)) throw new Error('Invalid email');
    const id = addContact(l.business_id, { name, title, email, phone, source, basis: 'verified' });
    res.json({ id, score: rescoreLead(l.id) });
  }));
  app.post('/api/leads/:id/tasks', rep, h((req, res) => res.json({ id: insert('tasks', { lead_id: Number(req.params.id), owner_id: req.user.id, title: String(req.body?.title || 'Follow up').slice(0, 200), due_at: req.body?.due_at || null }) })));
  app.post('/api/tasks/:id/done', rep, h((req, res) => { update('tasks', req.params.id, { done_at: now() }); res.json({ ok: true }); }));
  app.get('/api/tasks', (req, res) => res.json(all(`SELECT t.*, b.name FROM tasks t LEFT JOIN leads l ON l.id = t.lead_id LEFT JOIN businesses b ON b.id = l.business_id WHERE t.done_at IS NULL ORDER BY t.due_at LIMIT 100`)));

  // ---------- pipeline ----------
  app.get('/api/pipeline', (req, res) => {
    const demo = req.query.demo === 'exclude' ? 'AND l.is_demo = 0' : '';
    const own = req.query.mine ? `AND l.owner_id = ${Number(req.user.id)}` : '';
    checkSlas();
    const rows = all(`SELECT l.id, l.stage, l.score, l.class, l.value, l.is_demo, l.stage_locked, l.stage_changed_at, l.last_activity_at, l.next_action, l.suppressed, b.name, b.industry, b.city, b.zip,
      (SELECT r.due_at FROM response_slas r WHERE r.lead_id = l.id AND r.status IN ('open','breached') ORDER BY r.due_at LIMIT 1) AS sla_due
      FROM leads l JOIN businesses b ON b.id = l.business_id WHERE 1=1 ${demo} ${own} ORDER BY l.score DESC`);
    const lim = getSettings().pipeline.stalledDays;
    const cols = STAGES.map((s) => {
      const items = rows.filter((r) => r.stage === s.key);
      return { ...s, count: items.length, value: items.reduce((a, x) => a + (x.value || 0), 0),
        items: items.slice(0, Number(req.query.perColumn) || 40).map((x) => ({ ...x, industry: industryLabel(x.industry), stalled: (Date.now() - new Date(x.last_activity_at || x.stage_changed_at)) / 86400e3 >= (lim[x.stage] ?? lim.default) && !['new', 'verified', 'enriched', 'won', 'lost', 'nurture'].includes(x.stage) })) };
    });
    res.json({ columns: cols, forecast: forecast() });
  });

  // ---------- outreach ----------
  app.get('/api/outreach', (req, res) => {
    const st = req.query.status;
    const rows = all(`SELECT id FROM outreach ${st ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 200`, ...(st ? [st] : []));
    res.json(rows.map((r) => getOutreach(r.id, { reveal: ROLES.indexOf(req.user.role) >= 1 })));
  });
  app.patch('/api/outreach/:id', rep, h((req, res) => res.json(editOutreach(Number(req.params.id), req.body || {}))));
  app.post('/api/outreach/:id/approve', h(async (req, res) => {
    let o = await approveOutreach(Number(req.params.id), req.user);
    if (o.is_demo && o.status === 'approved') o = markSent(o.id, { actor: req.user.email });
    res.json(o);
  }));
  app.post('/api/outreach/:id/reject', rep, h((req, res) => { rejectOutreach(Number(req.params.id), req.user, req.body?.reason); res.json({ ok: true }); }));
  app.post('/api/outreach/:id/sent', rep, h((req, res) => res.json(markSent(Number(req.params.id), { actor: req.user.email, providerRef: 'manual' }))));
  app.post('/api/outreach/:id/response', rep, h(async (req, res) => res.json(await recordResponse(Number(req.params.id), String(req.body?.text || ''), { actor: req.user.email }))));
  app.post('/api/outreach/:id/recheck', rep, h((req, res) => { const o = one('SELECT * FROM outreach WHERE id = ?', req.params.id); const c = complianceCheck(o); update('outreach', o.id, { compliance: c, status: ['blocked', 'pending_approval'].includes(o.status) ? (c.ok ? 'pending_approval' : 'blocked') : o.status }); res.json(getOutreach(o.id)); }));
  app.get('/api/suppression', (_q, res) => res.json({ count: one('SELECT COUNT(*) n FROM suppression').n, recent: all('SELECT substr(email_hash,1,10) AS ref, reason, source, created_at FROM suppression ORDER BY created_at DESC LIMIT 50') }));
  app.post('/api/suppression', rep, h((req, res) => { if (!isEmail(req.body?.email)) throw new Error('Valid email required'); suppress(req.body.email, req.body.reason || 'manual', req.user.email); for (const c of all('SELECT business_id FROM contacts WHERE email_hash = ?', emailHash(req.body.email))) run('UPDATE leads SET suppressed = 1 WHERE business_id = ?', c.business_id); rescoreAll(); res.json({ ok: true }); }));
  app.post('/api/privacy/forget', mgr, h((req, res) => {
    if (!isEmail(req.body?.email)) throw new Error('Valid email required');
    res.json(erasePerson(req.body.email, { actor: req.user.email, suppress }));
  }));
  app.get('/api/campaigns', (_q, res) => res.json(all('SELECT * FROM campaigns ORDER BY id DESC').map((c) => ({ ...c, steps: J(c.steps, []), variants: J(c.variants, []) }))));
  app.post('/api/campaigns', mgr, h((req, res) => {
    const { name, offer, icp_id, variants = [], steps = [{ day: 0 }, { day: 4 }, { day: 11 }], budget = 0 } = req.body || {};
    if (!name) throw new Error('Name required');
    res.json({ id: insert('campaigns', { name, offer, icp_id: icp_id || null, variants: variants.slice(0, 2).map((v, i) => ({ key: 'AB'[i], cta: v.cta, angle: v.angle })), steps, budget: Number(budget) || 0 }) });
  }));
  app.get('/api/ab', (_q, res) => res.json(abResults()));

  // ---------- territories, ICPs, discovery ----------
  app.get('/api/territories', (_q, res) => res.json(all('SELECT * FROM territories ORDER BY id').map((t) => ({ ...t, zips: J(t.zips, []), polygon: J(t.polygon, null), industries: J(t.industries, []) }))));
  app.post('/api/territories', mgr, h(async (req, res) => {
    const t = req.body || {};
    if (!t.name || !['radius', 'zip_list', 'polygon', 'city', 'county', 'state'].includes(t.type)) throw new Error('name and a valid type are required');
    if (t.zip && t.center_lat == null) { const c = await resolveZip(t.zip); if (!c) throw new Error(`Could not resolve ZIP ${t.zip}`); t.center_lat = c.lat; t.center_lng = c.lng; t.zips = [t.zip, ...(t.zips || [])]; }
    if (t.radius_mi && !RADIUS_OPTIONS.includes(Number(t.radius_mi))) throw new Error(`Radius must be one of ${RADIUS_OPTIONS.join(', ')} miles`);
    const id = insert('territories', { name: t.name, type: t.type, zips: t.zips || [], center_lat: t.center_lat ?? null, center_lng: t.center_lng ?? null, radius_mi: t.radius_mi ? Number(t.radius_mi) : null,
      polygon: t.polygon || null, city: t.city || null, county: t.county || null, state: t.state || null, industries: t.industries || [], auto_discover: t.auto_discover === false ? 0 : 1, daily_target: Number(t.daily_target) || 25 });
    res.json({ id });
  }));
  app.delete('/api/territories/:id', mgr, h((req, res) => { run('UPDATE leads SET territory_id = NULL WHERE territory_id = ?', req.params.id); run('DELETE FROM territories WHERE id = ?', req.params.id); res.json({ ok: true }); }));
  app.post('/api/territories/:id/discover', rep, h(async (req, res) => {
    const t = one('SELECT * FROM territories WHERE id = ?', req.params.id);
    if (!t) throw Object.assign(new Error('Territory not found'), { status: 404 });
    res.json(await runAgent('discovery', `manual:${req.user.email}`, { territoryId: t.id }));
  }));
  app.post('/api/discover', rep, h(async (req, res) => {
    const { zip, radius_mi = 25, industries = [], target = 25 } = req.body || {};
    const c = await resolveZip(zip); if (!c) throw new Error('Enter a valid ZIP');
    const { haversineMi } = await import('./geo.js');
    const r = await discover({ area: { searches: [{ center: c, radiusMi: Number(radius_mi) }], center: c, label: `ZIP ${c.zip}`, contains: (b) => haversineMi(c, b) <= Number(radius_mi) }, industries, target: Math.min(100, Number(target)) });
    res.json(r);
  }));
  app.get('/api/icps', (_q, res) => res.json(all('SELECT * FROM icps ORDER BY id').map((i) => ({ ...i, industries: J(i.industries, []), needs: J(i.needs, []) }))));
  app.post('/api/icps', mgr, h((req, res) => {
    const i = req.body || {};
    if (!i.name) throw new Error('Name required');
    const row = { name: i.name, product: i.product, description: i.description, industries: i.industries || [], min_employees: i.min_employees ?? null, max_employees: i.max_employees ?? null,
      min_years: i.min_years ?? null, max_years: i.max_years ?? null, needs: i.needs || [], max_distance_mi: i.max_distance_mi ?? null, deal_value: Number(i.deal_value) || 0, active: i.active === false ? 0 : 1 };
    const id = i.id ? (update('icps', i.id, row), i.id) : insert('icps', row);
    rescoreAll();
    res.json({ id });
  }));
  app.delete('/api/icps/:id', mgr, h((req, res) => { run('UPDATE leads SET icp_id = NULL WHERE icp_id = ?', req.params.id); run('DELETE FROM icps WHERE id = ?', req.params.id); rescoreAll(); res.json({ ok: true }); }));

  // CSV import (e.g. exports from Apollo, Clay, a state registry download). Columns: name,address,city,state,zip,phone,website,email,industry,naics,lat,lng
  app.post('/api/import/leads', mgr, h(async (req, res) => {
    const { csv, source = 'import' } = req.body || {};
    const rows = parseCsv(String(csv || ''));
    if (!rows.length) throw new Error('No rows found');
    const stats = { rows: rows.length, created: 0, merged: 0, skipped: 0 };
    for (const r of rows.slice(0, 2000)) {
      const loc = r.lat ? { lat: Number(r.lat), lng: Number(r.lng) } : r.zip ? await resolveZip(r.zip) : null;
      if (!r.name || !loc) { stats.skipped++; continue; }
      const out = ingestRecord({ ...r, lat: loc.lat, lng: loc.lng, source: String(source).slice(0, 40), externalId: r.id ? `${source}:${r.id}` : null, contacts: r.email ? [{ email: r.email, name: r.contact_name, title: r.contact_title, source }] : [], signals: [] }, { leadSource: source });
      if (!out) { stats.skipped++; continue; }
      if (out.created) { stats.created++; await processLead(out.leadId, { audit: false }); } else stats.merged++;
    }
    res.json(stats);
  }));
  app.get('/api/export/leads.csv', mgr, (req, res) => {
    const rows = all(`SELECT l.id, b.name, b.industry, b.subindustry, b.naics, b.address, b.city, b.state, b.zip, b.lat, b.lng, b.phone, b.website, l.score, l.class, l.stage, l.value, l.distance_mi, l.source, l.is_demo, l.created_at
      FROM leads l JOIN businesses b ON b.id = l.business_id ORDER BY l.score DESC`);
    const cols = Object.keys(rows[0] || { id: 1 });
    const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
    res.type('text/csv').set('Content-Disposition', 'attachment; filename="skipalphabuzi-leads.csv"').send([cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n'));
  });

  // ---------- agents & assistant ----------
  app.get('/api/agents', (_q, res) => res.json({ agents: agentPerformance(), recent: all('SELECT id, agent, trigger, items, status, error, started_at, ms FROM agent_runs ORDER BY id DESC LIMIT 30') }));
  app.post('/api/agents/:name/run', rep, aiLimit, h(async (req, res) => res.json(await runAgent(req.params.name, `manual:${req.user.email}`, req.body || {}))));
  app.post('/api/assistant', aiLimit, h(async (req, res) => res.json(await ask(req.body?.text, req.user, req.body?.history || []))));
  app.post('/api/assistant/confirm/:id', rep, h(async (req, res) => res.json(await confirmAction(req.params.id, req.user))));

  // ---------- notifications, settings, users, audit ----------
  app.get('/api/notifications', (req, res) => { checkSlas(); res.json(all('SELECT * FROM notifications WHERE user_id IS NULL OR user_id = ? ORDER BY id DESC LIMIT 50', req.user.id)); });
  app.post('/api/notifications/read', (req, res) => { run('UPDATE notifications SET read = 1 WHERE user_id IS NULL OR user_id = ?', req.user.id); res.json({ ok: true }); });
  app.get('/api/settings', (_q, res) => res.json(getSettings()));
  app.put('/api/settings/:group', admin, h((req, res) => {
    const g = req.params.group;
    if (!(g in DEFAULT_SETTINGS)) throw new Error('Unknown settings group');
    if (g === 'scoring') {
      const w = req.body.weights || {};
      const sum = Object.values(w).reduce((a, b) => a + Number(b), 0);
      if (Math.round(sum) !== 100) throw new Error(`Scoring weights must add up to 100 (now ${sum})`);
    }
    if (g === 'automation' && req.body.googleCostPerRequest !== undefined) {
      const v = Number(req.body.googleCostPerRequest);
      if (!Number.isFinite(v) || v < 0 || v > 1) throw new Error('Google cost per request must be between 0 and 1 (USD)');
      req.body.googleCostPerRequest = v;
    }
    const next = { ...getSettings()[g], ...req.body };
    if (g === 'deliverability') {
      // Pause state and check results are system-managed; use the pause/resume endpoints.
      const cur = getSettings().deliverability;
      Object.assign(next, { pausedAt: cur.pausedAt, pauseReason: cur.pauseReason, lastDomainCheck: cur.lastDomainCheck });
      for (const k of ['maxBounceRate', 'maxComplaintRate', 'minSample', 'windowDays', 'reverifyDays', 'softBounceLimit'])
        if (!(Number(next[k]) > 0)) throw new Error(`${k} must be a positive number`);
      if (next.warmup?.enabled && !next.warmup.startDate) next.warmup = { ...next.warmup, startDate: now() };
    }
    if (g === 'sla') {
      const t = next.targets || {};
      for (const [k, v] of Object.entries(t)) if (!SIGNAL_TYPES[k] || !(Number(v) > 0) || Number(v) > 10080) throw new Error(`Invalid response target for ${k}`);
      const bh = next.businessHours || {};
      if (bh.enabled && !(bh.start >= 0 && bh.end <= 24 && bh.start < bh.end && Array.isArray(bh.days) && bh.days.length)) throw new Error('Business hours need a start before the end and at least one day');
      // Saving the acknowledgement template as an admin is the approval; any later edit re-stamps it.
      if (next.autoAck) next.autoAck = { ...next.autoAck, approvedBy: req.user.id, approvedByEmail: req.user.email, approvedAt: now() };
    }
    saveSetting(g, next);
    if (g === 'scoring') rescoreAll();
    if (g === 'automation') startScheduler();
    res.json(getSettings()[g]);
  }));
  app.get('/api/setup', mgr, (_q, res) => res.json(setupStatus()));
  app.get('/api/today', (req, res) => res.json(today(req.user, { scope: req.query.scope === 'team' ? 'team' : 'mine' })));
  // Live connectivity check from this server to each data provider.
  app.post('/api/providers/test', mgr, h(async (_q, res) => {
    const osm = config.osmEnabled ? await (await import('./providers/osm.js')).ping() : [];
    let google = null;
    if (config.googlePlacesKey) {
      const t0 = Date.now();
      try {
        const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': config.googlePlacesKey, 'X-Goog-FieldMask': 'places.id' }, body: JSON.stringify({ textQuery: 'dentist in Raleigh NC', pageSize: 1 }), signal: AbortSignal.timeout(15000) });
        google = { ok: r.ok, ms: Date.now() - t0, error: r.ok ? null : `HTTP ${r.status}: ${(await r.text()).slice(0, 160)}` };
      } catch (e) { google = { ok: false, ms: Date.now() - t0, error: e.cause?.code || e.message }; }
    }
    res.json({ osm, google });
  }));

  // ---------- closed-loop revenue ----------
  app.get('/api/revenue', (req, res) => {
    const demo = req.query.demo || '';
    res.json({ attribution: attribution({ dimension: req.query.dimension || 'source', demo, from: req.query.from }), calibration: calibration({ demo, bands: req.query.bands === 'decile' ? 'decile' : 'class' }),
      lostReasons: lostReasons({ demo }), model: modelStatus(), dimensions: DIMENSIONS, demoMode: config.demo });
  });
  app.get('/api/revenue/flow', (req, res) => res.json(stageFlow({ demo: req.query.demo || '', by: ['owner', 'industry'].includes(req.query.by) ? req.query.by : null, value: req.query.value })));
  app.post('/api/revenue/model/train', mgr, h((req, res) => res.json(trainModel({ demo: config.demo && req.body?.includeDemo ? '' : 'exclude' }))));
  app.post('/api/revenue/model/apply', admin, h((req, res) => {
    const m = getSettings().revenue.lastModel;
    if (!m?.weights) throw new Error('Train a model first');
    if (!m.recommend && !req.body?.force) throw new Error('The learned weights did not beat the current ones on held-out deals. Send force: true to apply anyway.');
    saveSetting('scoring', { ...getSettings().scoring, weights: m.weights });
    rescoreAll();
    insert('audit_log', { user_id: req.user.id, action: 'scoring.weights_from_model', detail: { from: m.currentWeights, to: m.weights, currentAuc: m.currentAuc, learnedAuc: m.learnedAuc } });
    res.json({ ok: true, weights: m.weights });
  }));

  // ---------- deliverability & data quality ----------
  app.get('/api/deliverability', (req, res) => {
    const s = getSettings();
    res.json({ paused: s.deliverability.pausedAt ? { at: s.deliverability.pausedAt, reason: s.deliverability.pauseReason } : null,
      health: sendingHealth({ demo: req.query.demo }), liveHealth: sendingHealth({ demo: 'exclude' }), cap: effectiveDailyCap(s),
      sentToday: one(`SELECT COUNT(*) n FROM outreach WHERE status = 'sent' AND step >= 1 AND is_demo = 0 AND sent_at >= ?`, new Date().toISOString().slice(0, 10)).n,
      domain: s.deliverability.lastDomainCheck, provider: s.outreach.provider === 'resend' && config.resendKey ? 'resend' : 'manual',
      webhook: { url: `${config.publicBaseUrl}/webhooks/email-events`, signed: Boolean(config.resendWebhookSecret), apiKey: Boolean(config.ingestApiKey) },
      recent: all(`SELECT o.id, o.lead_id, o.subject, o.delivery_status, o.bounce_type, o.bounced_at, o.complained_at, o.is_demo, b.name FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id
        WHERE o.bounce_type IS NOT NULL OR o.complained_at IS NOT NULL ORDER BY COALESCE(o.complained_at, o.bounced_at) DESC LIMIT 25`) });
  });
  app.post('/api/deliverability/domain-check', mgr, h(async (_q, res) => res.json(await domainHealth())));
  app.post('/api/deliverability/resume', admin, h((req, res) => { resumeSending(req.user); res.json({ ok: true }); }));
  app.post('/api/deliverability/pause', admin, h((req, res) => { pauseSending(String(req.body?.reason || `Paused manually by ${req.user.email}`).slice(0, 300), req.user.email); res.json({ ok: true }); }));
  app.get('/api/data-quality', (req, res) => res.json(qualityReport({ demo: req.query.demo })));
  app.post('/api/data-quality/verify', rep, h(async (req, res) => res.json(await verifyStaleContacts({ limit: Math.min(500, Number(req.body?.limit) || 200) }))));
  app.post('/api/contacts/:id/verify', rep, h(async (req, res) => { const r = await verifyContact(Number(req.params.id)); if (!r) throw Object.assign(new Error('Contact has no email'), { status: 404 }); const c = one('SELECT business_id FROM contacts WHERE id = ?', req.params.id); const l = one('SELECT id FROM leads WHERE business_id = ?', c.business_id); if (l) rescoreLead(l.id); res.json(r); }));
  app.post('/api/businesses/:id/close', rep, h((req, res) => res.json(markClosed(Number(req.params.id), String(req.body?.reason || 'Closed').slice(0, 200), req.user.email))));
  app.post('/api/businesses/:id/reopen', rep, h((req, res) => res.json(reopenBusiness(Number(req.params.id), req.user.email))));

  // ---------- speed to lead ----------
  app.get('/api/sla/queue', (req, res) => res.json(slaQueue({ demo: req.query.demo })));
  app.get('/api/sla/stats', (req, res) => res.json(slaStats({ demo: req.query.demo, from: req.query.from })));
  app.get('/api/sla/meta', (_q, res) => res.json({ channels: CHANNELS, buckets: BUCKETS.map(({ key, label }) => ({ key, label })) }));
  app.post('/api/leads/:id/respond', rep, h((req, res) => {
    const l = one('SELECT * FROM leads WHERE id = ?', req.params.id);
    if (!l) throw Object.assign(new Error('Lead not found'), { status: 404 });
    const channel = CHANNELS[req.body?.channel] ? req.body.channel : 'other';
    const note = String(req.body?.note || '').slice(0, 500);
    logActivity(l.id, 'response_logged', `${CHANNELS[channel]}${note ? `: ${note}` : ''}`, req.user.email, l.is_demo);
    const closed = markResponded(l.id, { channel, actor: req.user.email });
    if (!l.owner_id) update('leads', l.id, { owner_id: req.user.id });
    res.json({ ok: true, closedDeadlines: closed, sla: one(`SELECT * FROM response_slas WHERE lead_id = ? ORDER BY id DESC`, l.id) || null });
  }));
  app.post('/api/sla/:id/assign', mgr, h((req, res) => {
    const r = one('SELECT * FROM response_slas WHERE id = ?', req.params.id);
    const u = one('SELECT id, name, email FROM users WHERE id = ? AND disabled_at IS NULL', req.body?.userId);
    if (!r || !u) throw Object.assign(new Error('Deadline or user not found'), { status: 404 });
    update('response_slas', r.id, { owner_id: u.id });
    update('leads', r.lead_id, { owner_id: u.id });
    logActivity(r.lead_id, 'assigned', `Reassigned to ${u.name || u.email} by ${req.user.email}`, req.user.email);
    insert('notifications', { type: 'sla_assigned', title: `Assigned to you: respond by ${r.due_at.slice(11, 16)} UTC`, lead_id: r.lead_id, user_id: u.id });
    res.json({ ok: true });
  }));
  app.get('/api/team', (_q, res) => res.json(all(`SELECT id, name, email, role FROM users WHERE role IN ('rep','manager','admin') AND disabled_at IS NULL ORDER BY role, email`)));
  app.get('/api/users', admin, (_q, res) => res.json(all('SELECT id, email, name, role, created_at, disabled_at FROM users ORDER BY disabled_at IS NOT NULL, email')));
  const sessionCookie = (req, u) => `sab=${signSession({ uid: u.id, sv: u.session_version || 0 })}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${req.secure ? '; Secure' : ''}`;
  // Offboarding: disable (not delete, so history and audit stay intact), sign out everywhere,
  // and hand their open leads and response deadlines to the admin doing it.
  app.delete('/api/users/:id', admin, h((req, res) => {
    const u = one('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) throw new Error('User not found');
    if (u.id === req.user.id) throw new Error('You cannot disable your own account');
    if (u.role === 'admin' && !one(`SELECT 1 FROM users WHERE role = 'admin' AND disabled_at IS NULL AND id <> ?`, u.id)) throw new Error('Cannot disable the last active admin');
    run('UPDATE users SET disabled_at = ?, session_version = session_version + 1 WHERE id = ?', now(), u.id);
    const leads = run(`UPDATE leads SET owner_id = ? WHERE owner_id = ? AND stage NOT IN ('won','lost')`, req.user.id, u.id).changes;
    const slas = run(`UPDATE response_slas SET owner_id = ? WHERE owner_id = ? AND status IN ('open','breached')`, req.user.id, u.id).changes;
    run('UPDATE tasks SET owner_id = ? WHERE owner_id = ? AND done_at IS NULL', req.user.id, u.id);
    res.json({ ok: true, disabled: u.email, reassignedLeads: Number(leads), reassignedDeadlines: Number(slas) });
  }));
  app.post('/api/users/:id/enable', admin, h((req, res) => { run('UPDATE users SET disabled_at = NULL WHERE id = ?', req.params.id); res.json({ ok: true }); }));
  app.post('/api/users/:id/password', admin, h((req, res) => {
    const pw = String(req.body?.password || '');
    if (pw.length < 10) throw new Error('Password must be at least 10 characters');
    if (!run('UPDATE users SET pw_hash = ?, session_version = session_version + 1 WHERE id = ?', hashPassword(pw), req.params.id).changes) throw new Error('User not found');
    clearHits(accountBucket(one('SELECT email FROM users WHERE id = ?', req.params.id).email)); // an admin reset also lifts a sign-in lockout
    res.json({ ok: true });
  }));
  // Personal access tokens for the Claude connector. Each user manages their own; the token acts with their role.
  app.get('/api/me/tokens', (req, res) => res.json(listTokens(req.user.id)));
  app.post('/api/me/tokens', h((req, res) => res.json(createToken(req.user.id, req.body?.name))));
  app.delete('/api/me/tokens/:id', h((req, res) => { revokeToken(req.user.id, Number(req.params.id)); res.json({ ok: true }); }));
  app.post('/api/me/password', h((req, res) => {
    const { current, password } = req.body || {};
    const u = one('SELECT * FROM users WHERE id = ?', req.user.id);
    if (!verifyPassword(String(current || ''), u.pw_hash)) throw Object.assign(new Error('Current password is wrong'), { status: 400 });
    if (String(password || '').length < 10) throw new Error('New password must be at least 10 characters');
    run('UPDATE users SET pw_hash = ?, session_version = session_version + 1 WHERE id = ?', hashPassword(String(password)), u.id);
    res.set('Set-Cookie', sessionCookie(req, one('SELECT * FROM users WHERE id = ?', u.id))); // stay signed in here, signed out elsewhere
    res.json({ ok: true });
  }));
  app.post('/api/users', admin, h((req, res) => {
    const { email, name, role = 'rep', password } = req.body || {};
    if (!isEmail(email) || !ROLES.includes(role) || String(password || '').length < 10) throw new Error('Valid email, role and a password of 10+ characters required');
    res.json({ id: insert('users', { email: email.toLowerCase(), name, role, pw_hash: hashPassword(password) }) });
  }));
  app.get('/api/audit', admin, (_q, res) => res.json(all(`SELECT a.*, u.email FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 200`)));

  app.use('/api', (_q, res) => res.status(404).json({ error: 'Not found' }));
  return app;
}

function redact(body) {
  if (!body || typeof body !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(body)) out[k] = /password|email|phone|csv|token/i.test(k) ? '[redacted]' : typeof v === 'string' ? v.slice(0, 200) : v;
  return out;
}

export function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [head, ...data] = rows.filter((r) => r.some((x) => x.trim()));
  if (!head) return [];
  const keys = head.map((k) => k.trim().toLowerCase().replace(/\s+/g, '_'));
  return data.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] || '').trim()])));
}

function integrations() {
  return [
    { name: 'Claude (Anthropic)', status: aiAvailable() ? 'connected' : 'not configured', env: 'ANTHROPIC_API_KEY', use: 'Profiles, outreach drafts, reply classification, assistant, chatbot' },
    { name: 'OpenStreetMap / Overpass', status: config.osmEnabled ? 'enabled (no key)' : 'disabled', env: 'OSM_ENABLED', use: 'Business discovery (open data)' },
    { name: 'Google Places API (New)', status: config.googlePlacesKey ? 'connected' : 'not configured', env: 'GOOGLE_PLACES_API_KEY', use: 'Business discovery, place types, phone, website' },
    { name: 'Resend (email)', status: config.resendKey ? 'connected' : 'manual send mode', env: 'RESEND_API_KEY', use: 'Sending approved outreach with List-Unsubscribe headers' },
    { name: 'Webhooks (n8n, Clay, Zapier, Apollo)', status: config.ingestApiKey ? 'enabled' : 'set INGEST_API_KEY', env: 'INGEST_API_KEY', use: 'Push signals, replies and bookings into the platform' },
    { name: 'Website widget / B12 embed', status: 'available', env: '—', use: 'Consultation, assessment, pricing, chat, newsletter (/embed.js)' }
  ];
}

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:10vh auto;padding:0 16px;color:#191919;background:#f9f9f9}button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#2370cd;color:#fff;cursor:pointer}</style></head><body><main>${body}</main></body></html>`;

function landingPage(c) {
  const where = c.city ? `${c.city} (${c.zip})` : `ZIP ${c.zip}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.industryLabel)} in ${esc(where)} | ${esc(c.company)}</title><meta name="description" content="${esc(c.offer)} for ${esc(c.industryLabel.toLowerCase())} businesses in ${esc(where)}.">
<link rel="stylesheet" href="/landing.css"></head><body>
<header><strong>${esc(c.company)}</strong></header>
<main>
<section class="hero"><p class="eyebrow">${esc(c.industryLabel)} · ${esc(where)}</p>
<h1>Less admin, more booked customers for ${esc(c.industryLabel.toLowerCase())} businesses in ${esc(c.city || where)}</h1>
<p>${esc(c.offer)}. Local team, plain pricing, no long contracts.</p></section>
<section class="grid">
  <div class="card"><h2>Free consultation</h2><div data-sab-form="consultation" data-industry="${esc(c.industry)}" data-zip="${esc(c.zip)}"></div></div>
  <div class="card"><h2>2-minute digital assessment</h2><div data-sab-form="assessment" data-industry="${esc(c.industry)}" data-zip="${esc(c.zip)}"></div></div>
  <div class="card"><h2>Pricing calculator</h2><div data-sab-form="pricing" data-industry="${esc(c.industry)}" data-zip="${esc(c.zip)}"></div></div>
  <div class="card"><h2>Free guide</h2><div data-sab-form="resource" data-resource="${esc(c.industryLabel)} automation checklist" data-industry="${esc(c.industry)}" data-zip="${esc(c.zip)}"></div></div>
  <div class="card"><h2>Newsletter</h2><div data-sab-form="newsletter"></div></div>
</section></main>
<div data-sab-chat></div>
<script src="/embed.js" data-endpoint=""></script></body></html>`;
}
