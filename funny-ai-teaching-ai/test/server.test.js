import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { testFactory } from './helpers.js';
import { createApp } from '../src/server.js';
import { auth } from '../src/auth.js';
import { mockAdapters } from '../src/publish/mock.js';

let f, server, base;
before(async () => {
  f = testFactory({ env: { ADMIN_EMAIL: 'Admin@Example.com', ADMIN_PASSWORD: 'correct horse battery', SESSION_SECRET: 'x'.repeat(32) }, adapters: mockAdapters().adapters });
  auth(f.db, f.cfg).addUser('ed@example.com', 'editor-pass-123', 'editor');
  auth(f.db, f.cfg).addUser('view@example.com', 'viewer-pass-123', 'viewer');
  const app = createApp(f);
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); f.cleanup(); });

const H = { 'content-type': 'application/json', 'x-fait-request': '1' };
async function login(email, password) {
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password }) });
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], setCookie: r.headers.get('set-cookie') };
}
const call = (cookie, method, p, body, headers = H) => fetch(`${base}${p}`, { method, headers: { ...headers, cookie }, body: body ? JSON.stringify(body) : undefined });

test('health is public; the API is not', async () => {
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await fetch(`${base}/api/status`)).status, 401);
  assert.equal((await fetch(`${base}/api/episodes`)).status, 401);
  const r = await fetch(`${base}/healthz`);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('login: wrong password refused, cookie is HttpOnly + SameSite=Strict, email is case-insensitive', async () => {
  assert.equal((await login('admin@example.com', 'nope')).status, 401);
  const ok = await login('ADMIN@example.com', 'correct horse battery');
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /HttpOnly/); assert.match(ok.setCookie, /SameSite=Strict/);
  assert.equal((await call(ok.cookie, 'GET', '/api/status')).status, 200);
  assert.equal((await call(`${ok.cookie}tampered`, 'GET', '/api/status')).status, 401);
});

test('login is rate limited after 5 failures', async () => {
  for (let i = 0; i < 5; i++) await login('view@example.com', 'bad');
  assert.equal((await login('view@example.com', 'viewer-pass-123')).status, 429);
  f.db.run('DELETE FROM login_attempts');
});

test('RBAC: viewers read, editors act, only admins change mode/budget/accounts', async () => {
  const v = (await login('view@example.com', 'viewer-pass-123')).cookie;
  const e = (await login('ed@example.com', 'editor-pass-123')).cookie;
  const a = (await login('admin@example.com', 'correct horse battery')).cookie;
  assert.equal((await call(v, 'GET', '/api/episodes')).status, 200);
  assert.equal((await call(v, 'POST', '/api/pause', { on: true })).status, 403);
  assert.equal((await call(e, 'POST', '/api/pause', { on: true })).status, 200);
  assert.equal((await call(e, 'POST', '/api/pause', { on: false })).status, 200);
  assert.equal((await call(e, 'PUT', '/api/settings/budget', { dailyUsd: 1 })).status, 403);
  assert.equal((await call(e, 'POST', '/api/mode', { mode: 'manual' })).status, 403);
  assert.equal((await call(e, 'DELETE', '/api/accounts/youtube')).status, 403);
  assert.equal((await call(a, 'POST', '/api/mode', { mode: 'manual' })).status, 200);
  assert.equal((await call(a, 'POST', '/api/mode', { mode: 'semi' })).status, 200);
});

test('CSRF: state-changing requests without the custom header are refused', async () => {
  const a = (await login('admin@example.com', 'correct horse battery')).cookie;
  const r = await call(a, 'POST', '/api/pause', { on: true }, { 'content-type': 'application/json' });
  assert.equal(r.status, 403);
  assert.equal(f.db.getSetting('paused', false), false);
});

test('kill switch: an editor can stop publishing but only an admin can resume it', async () => {
  const e = (await login('ed@example.com', 'editor-pass-123')).cookie;
  const a = (await login('admin@example.com', 'correct horse battery')).cookie;
  assert.equal((await call(e, 'POST', '/api/kill-switch', { on: true })).status, 200);
  assert.equal(f.db.getSetting('kill_switch'), true);
  assert.equal((await call(e, 'POST', '/api/kill-switch', { on: false })).status, 403);
  assert.equal((await call(a, 'POST', '/api/kill-switch', { on: false })).status, 200);
  assert.equal(f.db.getSetting('kill_switch'), false);
  assert.ok(f.db.all("SELECT * FROM audit_log WHERE action LIKE 'kill_switch.%'").length >= 2);
});

test('fully autonomous mode cannot be switched on while readiness checks fail (demo setup)', async () => {
  const a = (await login('admin@example.com', 'correct horse battery')).cookie;
  const r = await call(a, 'POST', '/api/mode', { mode: 'full', confirm: 'ENABLE AUTONOMOUS PUBLISHING' });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Live AI provider/);
  assert.equal(f.orchestrator.mode(), 'semi');
});

test('planning endpoints create a calendar and the state machine rejects illegal jumps', async () => {
  const e = (await login('ed@example.com', 'editor-pass-123')).cookie;
  assert.equal((await call(e, 'POST', '/api/research')).status, 200);
  assert.equal((await call(e, 'POST', '/api/plan')).status, 200);
  const cal = await (await call(e, 'GET', '/api/calendar')).json();
  assert.ok(Array.isArray(cal.days ?? cal) );
  const eps = await (await call(e, 'GET', '/api/episodes')).json();
  const list = eps.episodes ?? eps;
  assert.ok(list.length >= 7, `expected a week planned, got ${list.length}`);
  const r = await call(e, 'POST', `/api/episodes/${list[0].id}/approve`);
  assert.equal(r.status, 409, 'cannot approve an episode that has not passed QA');
});

test('public media needs a valid signature and an approved episode', async () => {
  assert.equal((await fetch(`${base}/public-media/FAIT-1/instagram_reel.mp4`)).status, 404);
  assert.equal((await fetch(`${base}/public-media/FAIT-1/master.mp4?exp=9999999999&sig=x`)).status, 404);
  assert.equal((await fetch(`${base}/public-media/..%2F..%2Fetc/passwd?exp=9999999999&sig=x`)).status, 404);
});

test('secrets never leak through the accounts or settings API', async () => {
  const a = (await login('admin@example.com', 'correct horse battery')).cookie;
  assert.equal((await call(a, 'POST', '/api/accounts/instagram/token', { accessToken: 'SECRET-IG-TOKEN-1234567890-abcdef' })).status, 200);
  const txt = (await (await call(a, 'GET', '/api/accounts')).text()) + (await (await call(a, 'GET', '/api/settings')).text()) + (await (await call(a, 'GET', '/api/logs')).text());
  assert.ok(!txt.includes('SECRET-IG-TOKEN-1234567890-abcdef'));
  const raw = JSON.stringify(f.db.all('SELECT * FROM credentials'));
  assert.ok(!raw.includes('SECRET-IG-TOKEN-1234567890-abcdef'), 'stored encrypted');
});
