// Remote MCP server, so Claude (claude.ai, Desktop, mobile, Claude Code) can use SkipAlphaBuzi as a connector.
//
// Transport: MCP "Streamable HTTP", stateless. Every request is a POST of one JSON-RPC message (or an
// array of them) and gets a plain JSON reply; there are no server-initiated streams or sessions.
// Auth: a personal access token per user, sent as "Authorization: Bearer sab_pat_…". The token acts as
// that user, so roles apply exactly as in the app: viewers can read, reps and above can also write.
// Nothing here can send email: outreach is drafted into the approval queue and approved in the app.
import crypto from 'node:crypto';
import { all, one, insert, run, now, J } from './db.js';
import { config } from './config.js';
import { decrypt, isEmail, rateLimiter } from './security.js';
import { INDUSTRY_KEYS, industryLabel } from './industries.js';
import { STAGE_KEYS, logActivity } from './pipeline.js';
import { RADIUS_OPTIONS, resolveZip } from './geo.js';
import { searchLeads, followupsNeeded, nextBestActions, NEED_GROUPS } from './assistant.js';
import { ingestRecord, processLead } from './discovery.js';
import { draftOutreach } from './outreach.js';
import { dashboard } from './analytics.js';
import { today } from './today.js';
import { rescoreLead } from './scoring.js';

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SERVER_INFO = { name: 'skipalphabuzi', title: 'SkipAlphaBuzi', version: '0.2.0' };
const ROLES = ['viewer', 'rep', 'manager', 'admin'];
const atLeast = (user, role) => ROLES.indexOf(user.role) >= ROLES.indexOf(role);

// ---------- personal access tokens ----------
const TOKEN_PREFIX = 'sab_pat_';
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex'); // tokens are 256-bit random, so a plain hash is enough

export function createToken(userId, name) {
  const label = String(name || '').trim().slice(0, 60) || 'Claude connector';
  if (one('SELECT COUNT(*) n FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL', userId).n >= 10) throw new Error('You already have 10 active tokens. Revoke one first.');
  const token = TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
  const id = insert('api_tokens', { user_id: userId, name: label, token_hash: hashToken(token), prefix: token.slice(0, TOKEN_PREFIX.length + 6) });
  return { id, name: label, token }; // the token itself is shown once and never stored
}
export const listTokens = (userId) => all('SELECT id, name, prefix, created_at, last_used_at FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC', userId);
export function revokeToken(userId, id) {
  if (!run('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', now(), id, userId).changes) throw Object.assign(new Error('Token not found'), { status: 404 });
}
/** The user a bearer token belongs to, or null. Disabled users' tokens stop working at once. */
export function userForToken(token) {
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const row = one(`SELECT t.id AS token_id, t.last_used_at, u.id, u.email, u.name, u.role, u.disabled_at FROM api_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.revoked_at IS NULL`, hashToken(token));
  if (!row || row.disabled_at) return null;
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60e3) run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', now(), row.token_id);
  return { id: row.id, email: row.email, name: row.name, role: row.role, tokenId: row.token_id };
}

// ---------- tools ----------
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

const leadRef = (l) => ({ ...l, link: `${config.publicBaseUrl}/#/prospects?lead=${l.id ?? l.lead_id}` });

const TOOLS = [
  {
    name: 'search_leads', title: 'Search leads', minRole: 'viewer', annotations: READ,
    description: 'Search prospects already in SkipAlphaBuzi, best first. Filter by industry, ZIP and radius, lead class (hot/warm/cold/low), minimum score, pipeline stage, or a need group (outdated_website, ai_automation, recently_opened). Results are real records with their sources; this does not search the web or find new businesses.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      industry: str('Industry key', { enum: INDUSTRY_KEYS }), zip: str('US ZIP code to search around', { pattern: '^\\d{5}$' }),
      radius_mi: { type: 'number', enum: RADIUS_OPTIONS, description: 'Radius around the ZIP in miles (default 25)' },
      classes: { type: 'array', items: { type: 'string', enum: ['hot', 'warm', 'cold', 'low'] } },
      min_score: { type: 'number', minimum: 0, maximum: 100 }, stage: str('Pipeline stage', { enum: STAGE_KEYS }),
      need_group: str('Need group', { enum: Object.keys(NEED_GROUPS) }),
      sort: str('Sort order', { enum: ['score', 'distance'] }), limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Default 15' }
    } },
    run: async (input) => {
      const r = await searchLeads({ ...input, limit: input.limit || 15 });
      if (r.error) return { error: r.error };
      return { total: r.total, showing: r.leads.length, center: r.center, leads: r.leads.map(({ owner_id, ...l }) => leadRef(l)) };
    }
  },
  {
    name: 'find_lead', title: 'Find a lead by name', minRole: 'viewer', annotations: READ,
    description: 'Find leads whose business name contains the given text. Use this to get a lead_id before get_lead, add_note or draft_outreach.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: str('Part of the business name', { minLength: 2, maxLength: 100 }) } },
    run: (input) => {
      const q = `%${String(input.name).replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      const rows = all(`SELECT l.id, b.name, b.city, b.zip, l.score, l.class, l.stage FROM leads l JOIN businesses b ON b.id = l.business_id
        WHERE b.name LIKE ? ESCAPE '\\' ORDER BY l.score DESC LIMIT 10`, q);
      return { matches: rows.map(leadRef) };
    }
  },
  {
    name: 'get_lead', title: 'Lead details', minRole: 'viewer', annotations: READ,
    description: 'Full detail for one lead: business facts, score and why, signals with their sources, contacts (email and phone shown to reps and above), recent activity, outreach and open tasks.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['lead_id'], properties: { lead_id: { type: 'integer', minimum: 1 } } },
    run: (input, user) => {
      const l = one('SELECT * FROM leads WHERE id = ?', input.lead_id);
      if (!l) return { error: `No lead with id ${input.lead_id}` };
      const b = one('SELECT * FROM businesses WHERE id = ?', l.business_id);
      const reveal = atLeast(user, 'rep');
      return {
        lead: leadRef({ id: l.id, score: l.score, class: l.class, stage: l.stage, value: l.value, next_action: l.next_action, next_action_due: l.next_action_due, source: l.source, is_demo: Boolean(l.is_demo), opted_out: Boolean(l.suppressed), score_breakdown: J(l.score_breakdown, {}) }),
        business: { name: b.name, status: b.status, industry: industryLabel(b.industry), subindustry: b.subindustry, address: b.address, city: b.city, state: b.state, zip: b.zip,
          phone: b.phone, website: b.website, description: b.description, verification: b.verification, sources: J(b.sources, []) },
        signals: all('SELECT type, title, detail, source, source_url, observed_at, verification, category FROM signals WHERE business_id = ? ORDER BY observed_at DESC LIMIT 25', b.id),
        contacts: all('SELECT name, title, email_enc, phone_enc, email_hash, source, verify_status, is_role_account FROM contacts WHERE business_id = ?', b.id).map(({ email_enc, phone_enc, email_hash, ...c }) => ({
          ...c, email: reveal ? decrypt(email_enc) : email_enc ? 'hidden for viewers' : null, phone: reveal ? decrypt(phone_enc) : null,
          opted_out: Boolean(email_hash && one('SELECT 1 FROM suppression WHERE email_hash = ?', email_hash)) })),
        recent_activity: all('SELECT type, detail, actor, at FROM activities WHERE lead_id = ? ORDER BY at DESC, id DESC LIMIT 15', l.id),
        outreach: all('SELECT id, step, subject, status, response, sent_at FROM outreach WHERE lead_id = ? ORDER BY id DESC LIMIT 10', l.id),
        open_tasks: all('SELECT title, due_at FROM tasks WHERE lead_id = ? AND done_at IS NULL ORDER BY due_at', l.id)
      };
    }
  },
  {
    name: 'pipeline_summary', title: 'Pipeline summary', minRole: 'viewer', annotations: READ,
    description: 'Headline numbers: total and qualified leads, hot and warm counts, outreach sent, reply and booking rates, meetings, wins, win rate, revenue and open pipeline value, plus the stage funnel. Says whether demo data is included.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    run: () => { const d = dashboard({}); return { includesDemoData: d.includesDemo, demoShare: d.demoShare, kpis: d.kpis, funnel: d.funnel, byClass: d.byClass }; }
  },
  {
    name: 'my_day', title: 'My day', minRole: 'viewer', annotations: READ,
    description: 'What needs attention today for the signed-in user: overdue responses, replies, meetings, tasks and stalled deals, most urgent first.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { scope: str('mine (default) or team', { enum: ['mine', 'team'] }) } },
    run: (input, user) => today(user, { scope: input.scope === 'team' ? 'team' : 'mine' })
  },
  {
    name: 'followups_needed', title: 'Follow-ups needed', minRole: 'viewer', annotations: READ,
    description: 'Leads that need a follow-up now: stalled deals, recent positive or neutral replies, and fresh buying signals.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    run: () => followupsNeeded()
  },
  {
    name: 'next_best_actions', title: 'Next best actions', minRole: 'viewer', annotations: READ,
    description: 'The recommended next step for each of the top open opportunities.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { limit: { type: 'integer', minimum: 1, maximum: 30 } } },
    run: (input) => nextBestActions(input.limit || 10)
  },
  {
    name: 'pending_approvals', title: 'Outreach awaiting approval', minRole: 'viewer', annotations: READ,
    description: 'Outreach drafts waiting for a manager or admin to approve in the app.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    run: () => ({ drafts: all(`SELECT o.id, o.lead_id, o.subject, b.name, o.created_at FROM outreach o JOIN leads l ON l.id = o.lead_id JOIN businesses b ON b.id = l.business_id
      WHERE o.status = 'pending_approval' ORDER BY o.id DESC LIMIT 30`), approve_at: `${config.publicBaseUrl}/#/outreach` })
  },
  {
    name: 'add_business', title: 'Add a business', minRole: 'rep', annotations: WRITE,
    description: 'Add a real business you found (for example with web search) as a lead. Only add businesses confirmed on a real, public source, and pass that page as source_url. Never add a business, email or phone number that you inferred or guessed. If the business already exists it is merged, not duplicated. The lead is then enriched, its email verified and scored.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['name', 'source_url', 'zip'], properties: {
      name: str('Business name exactly as published', { minLength: 2, maxLength: 120 }),
      source_url: str('Public page where you confirmed this business (its website, a directory listing, a news item)', { format: 'uri', maxLength: 500 }),
      zip: str('US ZIP code of the business', { pattern: '^\\d{5}$' }),
      address: str('Street address', { maxLength: 200 }), city: str('City', { maxLength: 80 }), state: str('Two-letter state', { maxLength: 2 }),
      website: str('Business website', { format: 'uri', maxLength: 300 }), phone: str('Published business phone', { maxLength: 40 }),
      email: str('Published business email (only if shown on a public page)', { maxLength: 200 }),
      description: str('What the business does, from the source', { maxLength: 500 }),
      note: str('Why this business is a good prospect', { maxLength: 500 })
    } },
    run: async (input, user) => {
      if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(input.source_url)) return { error: 'source_url must be a public http(s) page where the business is shown' };
      if (input.website && !/^https?:\/\//i.test(input.website)) return { error: 'website must start with http:// or https://' };
      if (input.email && !isEmail(input.email)) return { error: 'email is not a valid address' };
      const loc = await resolveZip(input.zip);
      if (!loc) return { error: `Could not locate ZIP ${input.zip}` };
      const source = 'claude_connector';
      const r = ingestRecord({
        name: input.name.trim(), address: input.address, city: input.city, state: input.state?.toUpperCase(), zip: input.zip, lat: loc.lat, lng: loc.lng,
        website: input.website, phone: input.phone, description: input.description, source, sourceUrl: input.source_url,
        contacts: input.email ? [{ email: input.email, source: `Published on ${input.source_url} (added via Claude by ${user.email})`, basis: 'verified' }] : []
      }, { leadSource: source });
      if (!r) return { error: 'Could not add this business' };
      logActivity(r.leadId, 'note', `Added via Claude connector by ${user.email}. Source: ${input.source_url}${input.note ? ` — ${input.note}` : ''}`, user.email);
      if (r.created) await processLead(r.leadId); else rescoreLead(r.leadId);
      const l = one('SELECT id, score, class, stage FROM leads WHERE id = ?', r.leadId);
      return { created: r.created, merged_with_existing: !r.created, duplicate_matched_by: r.duplicateBy, lead: leadRef(l) };
    }
  },
  {
    name: 'add_note', title: 'Add a note', minRole: 'rep', annotations: WRITE,
    description: 'Add a note to a lead\'s activity history.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['lead_id', 'note'], properties: { lead_id: { type: 'integer', minimum: 1 }, note: str('The note', { minLength: 1, maxLength: 1000 }) } },
    run: (input, user) => {
      const l = one('SELECT id, is_demo FROM leads WHERE id = ?', input.lead_id);
      if (!l) return { error: `No lead with id ${input.lead_id}` };
      logActivity(l.id, 'note', input.note, `${user.email} (via Claude)`, l.is_demo);
      return { ok: true, lead_id: l.id };
    }
  },
  {
    name: 'draft_outreach', title: 'Draft outreach', minRole: 'rep', annotations: WRITE,
    description: 'Draft a personalised first email for up to 10 leads. Nothing is sent: drafts go to the approval queue, where a manager or admin reviews and approves them in SkipAlphaBuzi. Opted-out and closed businesses are skipped.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['lead_ids'], properties: { lead_ids: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'integer', minimum: 1 } } } },
    run: async (input, user) => {
      const results = [];
      for (const id of [...new Set(input.lead_ids)]) {
        try {
          const o = await draftOutreach(id, { actor: `${user.email} (via Claude)` });
          results.push({ lead_id: id, outreach_id: o.id, subject: o.subject, status: o.status, blockers: o.compliance?.blockers || [], warnings: o.compliance?.warnings || [] });
        } catch (e) { results.push({ lead_id: id, skipped: e.message }); }
      }
      return { sent: 0, note: 'Drafts only. Approve them in SkipAlphaBuzi before anything is sent.', approve_at: `${config.publicBaseUrl}/#/outreach`, results };
    }
  }
];
const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
export const toolsFor = (user) => TOOLS.filter((t) => atLeast(user, t.minRole));

// Minimal JSON Schema check for the shapes used above (types, enum, ranges, lengths, pattern, required, no extras).
function validate(schema, value, at = 'input') {
  const t = schema.type;
  if (t === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return `${at} must be an object`;
    for (const k of schema.required || []) if (value[k] === undefined || value[k] === null || value[k] === '') return `${at}.${k} is required`;
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined || v === null) continue;
      const s = schema.properties?.[k];
      if (!s) { if (schema.additionalProperties === false) return `${at}.${k} is not a known field`; continue; }
      const err = validate(s, v, `${at}.${k}`); if (err) return err;
    }
    return null;
  }
  if (t === 'array') {
    if (!Array.isArray(value)) return `${at} must be an array`;
    if (schema.minItems != null && value.length < schema.minItems) return `${at} needs at least ${schema.minItems} item(s)`;
    if (schema.maxItems != null && value.length > schema.maxItems) return `${at} allows at most ${schema.maxItems} items`;
    for (let i = 0; i < value.length; i++) { const err = validate(schema.items, value[i], `${at}[${i}]`); if (err) return err; }
    return null;
  }
  if (t === 'string') {
    if (typeof value !== 'string') return `${at} must be a string`;
    if (schema.minLength != null && value.trim().length < schema.minLength) return `${at} is too short`;
    if (schema.maxLength != null && value.length > schema.maxLength) return `${at} is too long (max ${schema.maxLength})`;
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${at} has the wrong format`;
  }
  if (t === 'number' || t === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (t === 'integer' && !Number.isInteger(value))) return `${at} must be ${t === 'integer' ? 'a whole number' : 'a number'}`;
    if (schema.minimum != null && value < schema.minimum) return `${at} must be at least ${schema.minimum}`;
    if (schema.maximum != null && value > schema.maximum) return `${at} must be at most ${schema.maximum}`;
  }
  if (t === 'boolean' && typeof value !== 'boolean') return `${at} must be true or false`;
  if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of: ${schema.enum.join(', ')}`;
  return null;
}

const toolResult = (data, isError = false) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }], ...(isError ? { isError: true } : { structuredContent: data }) });

async function callTool(params, user, ip) {
  const tool = TOOL_BY_NAME.get(params?.name);
  if (!tool) throw rpcError(-32602, `Unknown tool: ${params?.name}`);
  if (!atLeast(user, tool.minRole)) return toolResult({ error: `Your role (${user.role}) can only use read-only tools. Ask an admin for the ${tool.minRole} role to use ${tool.name}.` }, true);
  const input = params.arguments ?? {};
  const invalid = validate(tool.inputSchema, input);
  if (invalid) return toolResult({ error: `Invalid arguments: ${invalid}` }, true);
  insert('audit_log', { user_id: user.id, action: `mcp.${tool.name}`, entity: 'mcp', detail: { tool: tool.name, token: user.tokenId }, ip });
  try {
    const out = await tool.run(input, user);
    return out && out.error ? toolResult(out, true) : toolResult(out ?? { ok: true });
  } catch (e) {
    console.error(`[mcp] ${tool.name} failed:`, e.message);
    return toolResult({ error: e.message || 'Tool failed' }, true);
  }
}

// ---------- JSON-RPC over Streamable HTTP ----------
const rpcError = (code, message) => Object.assign(new Error(message), { rpcCode: code });
const INSTRUCTIONS = 'SkipAlphaBuzi is the user\'s lead-generation CRM. Use search_leads, find_lead and get_lead to look up real prospects already in it; every signal carries its source. '
  + 'add_business stores a business only with the public source_url where it was confirmed: never add made-up businesses, emails or phone numbers. '
  + 'draft_outreach never sends email: drafts wait for approval inside SkipAlphaBuzi. Records marked is_demo are sample data, not real businesses.';

async function handleMessage(msg, user, ctx) {
  const isRequest = msg && typeof msg === 'object' && typeof msg.method === 'string' && msg.id !== undefined && msg.id !== null;
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
  if (!isRequest) return null; // notifications and client responses need no reply
  try {
    let result;
    switch (msg.method) {
      case 'initialize': {
        const asked = msg.params?.protocolVersion;
        result = { protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS };
        break;
      }
      case 'ping': result = {}; break;
      case 'tools/list': result = { tools: toolsFor(user).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) }; break;
      case 'tools/call': result = await callTool(msg.params, user, ctx.ip); break;
      default: throw rpcError(-32601, `Method not found: ${msg.method}`);
    }
    return { jsonrpc: '2.0', id: msg.id, result };
  } catch (e) {
    return { jsonrpc: '2.0', id: msg.id, error: { code: e.rpcCode || -32603, message: e.rpcCode ? e.message : 'Internal error' } };
  }
}

/** Express handlers for /mcp. */
export function mcpRoutes(app) {
  const allowedOrigins = new Set(['https://claude.ai', 'https://claude.com', new URL(config.publicBaseUrl).origin]);
  const perUser = rateLimiter({ windowMs: 60e3, max: 120, key: (req) => `mcp${req.mcpUser.id}` });
  const guard = (req, res, next) => {
    // DNS-rebinding protection required by the MCP spec: browsers send Origin, Claude's servers don't.
    const origin = req.get('origin');
    if (origin && !allowedOrigins.has(origin)) return res.status(403).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Origin not allowed' } });
    const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
    const user = m && userForToken(m[1]);
    if (!user) {
      res.set('WWW-Authenticate', 'Bearer realm="SkipAlphaBuzi"');
      return res.status(401).json({ error: 'Missing or invalid token. Create one in SkipAlphaBuzi › Settings › Claude connector and send it as "Authorization: Bearer <token>".' });
    }
    const v = req.get('mcp-protocol-version');
    if (v && !PROTOCOL_VERSIONS.includes(v)) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: `Unsupported MCP-Protocol-Version: ${v}` } });
    req.mcpUser = user;
    next();
  };
  app.post('/mcp', guard, (req, res, next) => perUser(req, res, next), async (req, res) => {
    if (!req.is('application/json')) return res.status(415).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Content-Type must be application/json' } });
    const body = req.body;
    const ctx = { ip: req.ip };
    if (Array.isArray(body)) {
      if (!body.length || body.length > 20) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
      const out = (await Promise.all(body.map((m) => handleMessage(m, req.mcpUser, ctx)))).filter(Boolean);
      return out.length ? res.json(out) : res.status(202).end();
    }
    const out = await handleMessage(body, req.mcpUser, ctx);
    return out ? res.json(out) : res.status(202).end();
  });
  // No server-initiated stream and no sessions in this stateless server.
  app.all('/mcp', guard, (_req, res) => res.set('Allow', 'POST').status(405).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Method not allowed: use POST' } }));
  // Malformed JSON body: answer as JSON-RPC instead of Express's HTML error page.
  app.use('/mcp', (err, _req, res, next) => (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large'
    ? res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) : next(err)));
}
