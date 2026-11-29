import { envReport, ROOT } from './env.js';
import express from 'express';
import cron from 'node-cron';
import crypto from 'node:crypto';
import path from 'node:path';
import { store } from './store.js';
import { runScan } from './scan.js';
import { authUrl, handleCallback, createDraft, sendReply } from './gmail.js';
import { triageEmail, liveAvailable, loadProfile } from './triage.js';

const app = express();
const PORT = process.env.PORT || 3000;
const MOCK = process.env.MOCK === '1';
const APPROVE_MODE = process.env.APPROVE_MODE === 'send' ? 'send' : 'draft';

app.disable('x-powered-by');
app.set('trust proxy', 1); // correct client IPs behind Render/Heroku-style proxies
app.use(express.json({ limit: '200kb' }));

app.get('/healthz', (_req, res) => res.json({ ok: true }));

// --- Basic auth on everything else ---
const PASSWORD = process.env.DASHBOARD_PASSWORD;
if (!MOCK && (!PASSWORD || PASSWORD === 'change-me')) {
  console.error('Set DASHBOARD_PASSWORD in .env before running in production.');
  process.exit(1);
}
app.use((req, res, next) => {
  if (MOCK && !PASSWORD) return next();
  const [, b64] = (req.headers.authorization || '').split(' ');
  const pass = b64 ? Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':') : '';
  const ok = pass.length === PASSWORD.length && crypto.timingSafeEqual(Buffer.from(pass), Buffer.from(PASSWORD));
  if (ok) return next();
  res.set('WWW-Authenticate', 'Basic realm="Inbox Copilot"').status(401).send('Auth required');
});

app.use(express.static(path.join(ROOT, 'public')));

// --- Google OAuth ---
const states = new Set();
app.get('/auth/google', (_req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  states.add(state);
  res.redirect(`${authUrl()}&state=${state}`);
});
app.get('/oauth2callback', async (req, res) => {
  if (!states.delete(req.query.state)) return res.status(400).send('Invalid state');
  try {
    const email = await handleCallback(req.query.code);
    console.log(`Connected Gmail: ${email}`);
    res.redirect('/?connected=1');
  } catch (err) {
    res.status(500).send(`OAuth failed: ${err.message}`);
  }
});
app.post('/api/disconnect', (_req, res) => { store.clearTokens(); res.json({ ok: true }); });

// --- API ---
app.get('/api/status', (_req, res) => {
  const t = store.getTokens();
  res.json({
    mock: MOCK,
    connected: MOCK || Boolean(t?.refresh_token || t?.access_token),
    email: MOCK ? 'demo@example.com' : t?.email || null,
    approveMode: APPROVE_MODE,
    liveTry: tryIsLive(),
    profile: (({ creatorName, handle }) => ({ creatorName, handle }))(loadProfile()),
    ...(MOCK ? {} : { startup: envReport() }),
    lastScan: store.getLastScan(),
    counts: {
      pending: store.listItems('pending').length,
      flagged: store.listItems('flagged').length,
      done: store.listItems('approved').length + store.listItems('sent').length
    }
  });
});

app.get('/api/items', (req, res) => {
  const items = store.listItems(req.query.status).map(({ body, ...i }) => ({ ...i, preview: (body || i.snippet || '').slice(0, 600) }));
  res.json(items);
});

app.post('/api/scan', async (_req, res) => res.json(await runScan()));

app.patch('/api/items/:id', (req, res) => {
  const item = store.getItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  const { draft } = req.body || {};
  if (typeof draft !== 'string') return res.status(400).json({ error: 'draft must be a string' });
  res.json(store.upsertItem({ id: item.id, draft }));
});

app.post('/api/items/:id/approve', async (req, res) => {
  const item = store.getItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  if (item.status !== 'pending') return res.status(409).json({ error: `Already ${item.status}` });
  const body = typeof req.body?.draft === 'string' ? req.body.draft : item.draft;
  if (!body?.trim()) return res.status(400).json({ error: 'Reply is empty' });
  try {
    let ref = 'mock';
    if (!MOCK) ref = APPROVE_MODE === 'send' ? await sendReply(item, body) : await createDraft(item, body);
    const status = APPROVE_MODE === 'send' ? 'sent' : 'approved';
    res.json(store.upsertItem({ id: item.id, draft: body, status, gmailRef: ref, actedAt: new Date().toISOString() }));
  } catch (err) {
    res.status(502).json({ error: `Gmail error: ${err.message}` });
  }
});

app.post('/api/items/:id/skip', (req, res) => {
  const item = store.getItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  res.json(store.upsertItem({ id: item.id, status: 'skipped', actedAt: new Date().toISOString() }));
});

// --- Playground: paste any email, get a live triage + draft (great for demos) ---
const tryIsLive = () => liveAvailable() && process.env.TRY_LIVE !== '0';
const hits = new Map();
let day = new Date().toDateString(), dayCount = 0;
const PER_IP_HOUR = Number(process.env.TRY_PER_IP_HOUR || 10);
const PER_DAY = Number(process.env.TRY_PER_DAY || 200);
app.post('/api/try', async (req, res) => {
  const { from = '', subject = '', body = '' } = req.body || {};
  if (typeof body !== 'string' || body.trim().length < 20) return res.status(400).json({ error: 'Paste an email body (at least a sentence or two).' });
  if (body.length > 6000 || String(subject).length > 300 || String(from).length > 300) return res.status(400).json({ error: 'That email is too long for the demo — trim it to under 6,000 characters.' });
  const live = tryIsLive();
  if (live) {
    const now = Date.now();
    if (new Date().toDateString() !== day) { day = new Date().toDateString(); dayCount = 0; }
    const recent = (hits.get(req.ip) || []).filter((t) => now - t < 3600e3);
    if (recent.length >= PER_IP_HOUR || dayCount >= PER_DAY) return res.status(429).json({ error: 'Demo limit reached — try again in a little while.' });
    hits.set(req.ip, [...recent, now]); dayCount++;
  }
  try {
    const email = { from: String(from) || 'Unknown sender <unknown@example.com>', subject: String(subject) || '(no subject)', body, receivedAt: new Date().toISOString() };
    const started = Date.now();
    const triage = await triageEmail(email, loadProfile(), { live });
    res.json({ triage, live, ms: Date.now() - started });
  } catch (err) {
    console.error('Playground error:', err.message);
    res.status(502).json({ error: 'The AI step failed — please try again.' });
  }
});

// --- Daily schedule ---
const schedule = process.env.SCAN_CRON || '17 8 * * *';
if (!MOCK && cron.validate(schedule)) {
  cron.schedule(schedule, () => runScan().then((r) => console.log('Scheduled scan:', JSON.stringify(r))), {
    timezone: process.env.TZ || 'America/New_York'
  });
}

const server = app.listen(PORT, () => {
  console.log(`Inbox Copilot on http://localhost:${PORT}${MOCK ? ' (MOCK mode)' : ''} — daily scan "${schedule}"`);
  console.log('Startup check:', JSON.stringify(envReport(), null, 2));
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use — an older copy of the app is still running.\nClose the other PowerShell window running it (or restart your computer), then run npm start again.\n`);
    process.exit(1);
  }
  throw err;
});
