// Claude connector (remote MCP server). Runs locally against an in-memory database; nothing is sent.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-mcp-'));
Object.assign(process.env, { DEMO: '0', ADMIN_EMAIL: 'admin@mcp.test', ADMIN_PASSWORD: 'admin-pass-123456', SCHEDULER: '0', WEBSITE_AUDIT: '0', OSM_ENABLED: '0', EMAIL_VERIFY: '0', SESSION_SECRET: 'mcp-test-secret' });
delete process.env.ANTHROPIC_API_KEY; delete process.env.GOOGLE_PLACES_API_KEY; delete process.env.RESEND_API_KEY;

const { openDb, one, all, insert, run } = await import('../src/db.js');
openDb(':memory:');
const { syncAdminFromEnv, ensureDefaults } = await import('../src/seed.js');
const { hashPassword } = await import('../src/security.js');
const { ingestRecord, processLead } = await import('../src/discovery.js');
const { createToken } = await import('../src/mcp.js');
const { createApp } = await import('../src/app.js');

syncAdminFromEnv(); ensureDefaults();
const uid = (role) => insert('users', { email: `${role}@mcp.test`, name: role, role, pw_hash: hashPassword(`${role}-pass-123456`) });
const viewerId = uid('viewer'), repId = uid('rep');
const viewerTok = createToken(viewerId, 'test').token;
const repTok = createToken(repId, 'test').token;

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const post = (token, body, headers = {}) => fetch(`${base}/mcp`, { method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body) });
let rid = 0;
async function rpc(token, method, params) {
  const r = await post(token, { jsonrpc: '2.0', id: ++rid, method, params });
  assert.equal(r.status, 200, `${method} -> HTTP ${r.status}`);
  return r.json();
}
const call = async (token, name, args) => (await rpc(token, 'tools/call', { name, arguments: args })).result;
const parse = (result) => JSON.parse(result.content[0].text);

const r0 = ingestRecord({ name: 'Raleigh Smile Dental', lat: 35.78, lng: -78.64, zip: '27601', address: '1 Fayetteville St', naics: '621210', website: 'https://raleighsmile.test', source: 'test fixture',
  contacts: [{ email: 'office@raleighsmile.test', name: 'Pat Lee', source: 'test fixture' }], signals: [{ type: 'hiring', source: 'test fixture', observedAt: new Date().toISOString() }] });
await processLead(r0.leadId, { audit: false });
run(`UPDATE leads SET stage = 'qualified' WHERE id = ?`, r0.leadId);

test('MCP1: requests without a valid, active token are refused with 401', async () => {
  const none = await post(null, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(none.status, 401);
  assert.match(none.headers.get('www-authenticate') || '', /^Bearer/);
  assert.equal((await post('sab_pat_not-a-real-token', { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401);
  assert.equal((await post(repTok, { jsonrpc: '2.0', id: 1, method: 'ping' }, { authorization: `Basic ${repTok}` })).status, 401, 'only the Bearer scheme is accepted');

  const t = createToken(repId, 'to revoke');
  assert.equal((await post(t.token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 200);
  run('UPDATE api_tokens SET revoked_at = ? WHERE id = ?', new Date().toISOString(), t.id);
  assert.equal((await post(t.token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401, 'revoked token');

  const gone = uid('manager');
  const g = createToken(gone, 'x');
  run('UPDATE users SET disabled_at = ? WHERE id = ?', new Date().toISOString(), gone);
  assert.equal((await post(g.token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401, 'disabled user');
});

test('MCP2: protocol basics — initialize, notifications, unknown methods, wrong verbs, origins, bad JSON', async () => {
  const init = await rpc(repTok, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.ok(init.result.capabilities.tools);
  assert.equal(init.result.serverInfo.name, 'skipalphabuzi');
  const future = await rpc(repTok, 'initialize', { protocolVersion: '2099-01-01', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(future.result.protocolVersion, '2025-11-25', 'unknown version -> server proposes its latest');

  const note = await post(repTok, { jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(note.status, 202);
  assert.equal((await rpc(repTok, 'nope/method')).error.code, -32601);
  assert.equal((await rpc(repTok, 'tools/call', { name: 'no_such_tool', arguments: {} })).error.code, -32602);
  assert.equal((await fetch(`${base}/mcp`, { headers: { authorization: `Bearer ${repTok}` } })).status, 405);
  assert.equal((await post(repTok, { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://evil.example' })).status, 403, 'DNS-rebinding guard');
  assert.equal((await post(repTok, { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://claude.ai' })).status, 200);
  assert.equal((await post(repTok, { jsonrpc: '2.0', id: 1, method: 'ping' }, { 'mcp-protocol-version': '1999-01-01' })).status, 400);
  const bad = await post(repTok, '{"jsonrpc":"2.0", oops');
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, -32700);
});

test('MCP3: a viewer token sees only read-only tools and is refused every write tool, with nothing written', async () => {
  const viewerTools = (await rpc(viewerTok, 'tools/list')).result.tools.map((t) => t.name);
  const repTools = (await rpc(repTok, 'tools/list')).result.tools.map((t) => t.name);
  for (const w of ['add_business', 'add_note', 'draft_outreach']) { assert.ok(!viewerTools.includes(w), w); assert.ok(repTools.includes(w), w); }
  for (const t of (await rpc(repTok, 'tools/list')).result.tools) assert.equal(t.annotations.readOnlyHint, viewerTools.includes(t.name), `${t.name} readOnlyHint`);

  const before = { b: one('SELECT COUNT(*) n FROM businesses').n, a: one('SELECT COUNT(*) n FROM activities').n, o: one('SELECT COUNT(*) n FROM outreach').n };
  for (const [name, args] of [['add_business', { name: 'Sneaky Co', source_url: 'https://example.com/sneaky', zip: '27601' }], ['add_note', { lead_id: r0.leadId, note: 'x' }], ['draft_outreach', { lead_ids: [r0.leadId] }]]) {
    const res = await call(viewerTok, name, args);
    assert.equal(res.isError, true, name);
    assert.match(parse(res).error, /read-only/);
  }
  assert.deepEqual({ b: one('SELECT COUNT(*) n FROM businesses').n, a: one('SELECT COUNT(*) n FROM activities').n, o: one('SELECT COUNT(*) n FROM outreach').n }, before);
});

test('MCP4: read tools return real records; contact details are hidden from viewers', async () => {
  const s = parse(await call(viewerTok, 'search_leads', { zip: '27601', radius_mi: 10 }));
  assert.ok(s.leads.some((l) => l.id === r0.leadId));
  assert.match(s.leads[0].link, /#\/prospects\?lead=\d+$/);
  const f = parse(await call(viewerTok, 'find_lead', { name: 'smile' }));
  assert.equal(f.matches[0].id, r0.leadId);
  assert.equal(parse(await call(viewerTok, 'find_lead', { name: '%%' })).matches.length, 0, 'LIKE wildcards are escaped');

  const v = parse(await call(viewerTok, 'get_lead', { lead_id: r0.leadId }));
  assert.equal(v.contacts[0].email, 'hidden for viewers');
  const r = parse(await call(repTok, 'get_lead', { lead_id: r0.leadId }));
  assert.equal(r.contacts[0].email, 'office@raleighsmile.test');
  assert.ok(r.signals.every((x) => x.source), 'every signal carries its source');

  const p = parse(await call(viewerTok, 'pipeline_summary', {}));
  assert.ok(p.kpis.totalLeads >= 1);
  assert.equal(p.includesDemoData, false);
  for (const t of ['my_day', 'followups_needed', 'next_best_actions', 'pending_approvals']) assert.ok(!(await call(viewerTok, t, {})).isError, t);
  assert.equal((await call(viewerTok, 'get_lead', { lead_id: 999999 })).isError, true);
});

test('MCP5: arguments are validated against the tool schema', async () => {
  for (const [name, args, re] of [
    ['get_lead', { lead_id: 'one' }, /whole number/], ['get_lead', {}, /required/], ['search_leads', { classes: ['scorching'] }, /one of/],
    ['search_leads', { limit: 500 }, /at most 50/], ['search_leads', { surprise: 1 }, /not a known field/], ['draft_outreach', { lead_ids: [] }, /at least 1/]
  ]) {
    const res = await call(repTok, name, args);
    assert.equal(res.isError, true, `${name} ${JSON.stringify(args)}`);
    assert.match(parse(res).error, re);
  }
});

test('MCP6: add_business requires a public source, records it, and merges duplicates instead of creating them', async () => {
  const noSrc = await call(repTok, 'add_business', { name: 'Oak City Bakery', zip: '27601' });
  assert.equal(noSrc.isError, true);
  assert.match(parse(noSrc).error, /source_url is required/);
  assert.equal((await call(repTok, 'add_business', { name: 'Oak City Bakery', zip: '27601', source_url: 'not a url' })).isError, true);
  assert.equal((await call(repTok, 'add_business', { name: 'Oak City Bakery', zip: '27601', source_url: 'https://oakcitybakery.test', email: 'nope' })).isError, true);

  const a = parse(await call(repTok, 'add_business', { name: 'Oak City Bakery', zip: '27601', source_url: 'https://www.yelp.com/biz/oak-city-bakery-raleigh', website: 'https://oakcitybakery.test', address: '5 Hargett St', email: 'hello@oakcitybakery.test', note: 'Website looks dated' }));
  assert.equal(a.created, true);
  const l = one('SELECT * FROM leads WHERE id = ?', a.lead.id);
  assert.equal(l.source, 'claude_connector');
  const b = one('SELECT * FROM businesses WHERE id = ?', l.business_id);
  assert.equal(b.verification, 'unverified', 'a single user-supplied source does not make it verified');
  const act = all('SELECT detail, actor FROM activities WHERE lead_id = ?', l.id).map((x) => x.detail).join('\n');
  assert.match(act, /yelp\.com\/biz\/oak-city-bakery-raleigh/);
  assert.match(act, /rep@mcp\.test/);
  const c = one('SELECT source FROM contacts WHERE business_id = ?', b.id);
  assert.match(c.source, /yelp\.com/);

  const again = parse(await call(repTok, 'add_business', { name: 'Oak City Bakery', zip: '27601', source_url: 'https://oakcitybakery.test/about', website: 'https://www.oakcitybakery.test' }));
  assert.equal(again.created, false);
  assert.equal(again.lead.id, a.lead.id);
  assert.equal(one(`SELECT COUNT(*) n FROM businesses WHERE name = 'Oak City Bakery'`).n, 1);
});

test('MCP7: draft_outreach only drafts into the approval queue; add_note is attributed', async () => {
  const realFetch = globalThis.fetch; const calls = [];
  globalThis.fetch = (u, o) => { if (!String(u).startsWith(base)) calls.push(String(u)); return realFetch(u, o); };
  try {
    const d = parse(await call(repTok, 'draft_outreach', { lead_ids: [r0.leadId, 999999] }));
    assert.equal(d.sent, 0);
    const ok = d.results.find((x) => x.lead_id === r0.leadId);
    assert.ok(ok.outreach_id, JSON.stringify(d.results));
    assert.ok(d.results.find((x) => x.lead_id === 999999).skipped);
    const o = one('SELECT status, sent_at FROM outreach WHERE id = ?', ok.outreach_id);
    assert.ok(['pending_approval', 'blocked'].includes(o.status), o.status);
    assert.equal(o.sent_at, null);
    assert.ok(!calls.some((u) => /resend|sendgrid|mailgun|smtp/i.test(u)), `no email provider called: ${calls}`);
  } finally { globalThis.fetch = realFetch; }

  assert.equal(parse(await call(repTok, 'add_note', { lead_id: r0.leadId, note: 'Called, left voicemail' })).ok, true);
  const n = one(`SELECT actor FROM activities WHERE lead_id = ? AND detail = 'Called, left voicemail'`, r0.leadId);
  assert.equal(n.actor, 'rep@mcp.test (via Claude)');
});

test('MCP8: tokens are stored only as hashes, shown once, listed without the secret, and revocable from the app', async () => {
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'rep@mcp.test', password: 'rep-pass-123456' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const api = (p, method = 'GET', body) => fetch(base + p, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const created = await (await api('/api/me/tokens', 'POST', { name: 'My Claude' })).json();
  assert.match(created.token, /^sab_pat_[A-Za-z0-9_-]{43}$/);
  const dump = JSON.stringify(all('SELECT * FROM api_tokens'));
  assert.ok(!dump.includes(created.token), 'raw token not stored');
  const list = await (await api('/api/me/tokens')).json();
  assert.ok(list.some((t) => t.id === created.id && t.name === 'My Claude'));
  assert.ok(!JSON.stringify(list).includes(created.token), 'list never returns the secret');
  assert.ok(!JSON.stringify(all('SELECT detail FROM audit_log')).includes(created.token), 'audit log never stores the secret');

  assert.equal((await post(created.token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 200);
  assert.equal((await api(`/api/me/tokens/${created.id}`, 'DELETE')).status, 200);
  assert.equal((await post(created.token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401);
  // Someone else's token can't be revoked through your account.
  assert.equal((await api(`/api/me/tokens/${one('SELECT id FROM api_tokens WHERE user_id = ?', viewerId).id}`, 'DELETE')).status, 404);
});
