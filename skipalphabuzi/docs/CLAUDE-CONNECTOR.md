# Claude connector (MCP)

SkipAlphaBuzi runs a remote [MCP](https://modelcontextprotocol.io) server at `/mcp`, so you can work with your pipeline from Claude: on claude.ai, in the Claude desktop and mobile apps, and in Claude Code.

You can ask things like:
- "Which hot leads in 27610 haven't been contacted yet?"
- "Open Raleigh Smile Dental and tell me why it scored 84."
- "What needs my attention today?"
- "I found this bakery on Yelp. Add it as a lead and draft an intro email."

## What Claude can and can't do

Claude acts as **you**, with **your role**. A viewer's token sees only the read-only tools.

| Tool | Role | What it does |
|---|---|---|
| `search_leads` | viewer+ | Search prospects already in SkipAlphaBuzi by industry, ZIP and radius, class, score, stage or need |
| `find_lead` | viewer+ | Find a lead by part of its business name |
| `get_lead` | viewer+ | Full lead detail: score breakdown, signals with sources, contacts, activity, outreach, open tasks. Emails and phones are hidden from viewers, as in the app |
| `pipeline_summary` | viewer+ | Headline KPIs and the stage funnel. Says when demo data is included |
| `my_day` | viewer+ | The *Today* list: overdue responses, replies, meetings, tasks and stalled deals |
| `followups_needed`, `next_best_actions`, `pending_approvals` | viewer+ | The same lists the in-app assistant uses |
| `add_business` | rep+ | Add a business **with the public page where it was confirmed** (`source_url`, required). Duplicates are merged. The lead is then enriched, its email verified and scored. It stays *unverified* until a second source confirms it |
| `add_note` | rep+ | Add a note to a lead's history, attributed to you "(via Claude)" |
| `draft_outreach` | rep+ | Draft first emails for up to 10 leads **into the approval queue** |

**What it can't do:**
- **Send email.** Every draft waits for a manager or admin to approve it inside SkipAlphaBuzi.
- **Change Settings, manage users, delete anything, or run paid discovery.**

Every tool call is written to the audit log as `mcp.<tool>`.

**About fabrication:** the server can't tell whether Claude made a business up. It does make that hard and traceable:
- The tool description tells Claude never to add invented businesses or contact details.
- `add_business` refuses a business without a public `source_url`, and records that URL in the lead's activity and on any contact.
- The lead is marked unverified, and the email goes through normal verification before anyone can send to it.

Treat leads with source `claude_connector` like any other single-source lead: check them before outreach.

## Set it up

### 1. Create a token in SkipAlphaBuzi
Go to **Settings › Claude connector › Create token**, name it (for example "Claude on my laptop"), and copy it. It starts with `sab_pat_`.

The token is shown **once**; only a hash is stored. Each user can have up to 10 active tokens.

### 2a. claude.ai, Claude Desktop or mobile
1. In Claude, open **Settings › Connectors › Add custom connector**.
2. **Name:** `SkipAlphaBuzi`.
3. **Remote MCP server URL:** `https://<your-service>.onrender.com/mcp`
4. Under authentication, add a **request header**:
   - name `Authorization`
   - value `Bearer sab_pat_…` (the word Bearer, a space, then your token)
5. Save, then enable the connector in a chat from the tools menu.

Claude's own instructions for this screen are in [Authenticate with request headers](https://claude.com/docs/connectors/custom/add-unlisted.md#authenticate-with-request-headers).

> **Team and Enterprise plans:** a custom connector with a request header is added by an Owner, and everyone in that Claude organization then uses the **same** token, so everyone acts as the user who created it. Create the token on a dedicated **viewer** account (read-only) for shared use. Alternatively, have each person use their own token in Claude Code, or on an individual Claude plan.

### 2b. Claude Code
```bash
claude mcp add --transport http skipalphabuzi https://<your-service>.onrender.com/mcp \
  --header "Authorization: Bearer sab_pat_…"
```

### 3. Revoke
**Settings › Claude connector › Revoke** stops a token immediately.

Disabling a user in **Settings › Users** also stops all of that user's tokens at once.

## Requirements
- **`PUBLIC_BASE_URL`** must be set to your public address (see [GO-LIVE](GO-LIVE.md)). The links Claude shows point there, and browser requests to `/mcp` are only accepted from that origin, claude.ai and claude.com.
- **HTTPS:** the app must be served over HTTPS. Render does this for you.

## Technical notes
- **Transport and protocol:**
  - MCP Streamable HTTP, stateless: each `POST /mcp` carries one JSON-RPC message and gets a JSON reply, and `GET /mcp` returns 405.
  - Protocol versions supported: 2025-11-25, 2025-06-18 and 2025-03-26.
  - Tool annotations mark read-only tools (`readOnlyHint`).
- **Authentication:**
  - The header is `Authorization: Bearer <token>`; a missing or invalid token gets `401` with a `WWW-Authenticate: Bearer` header.
  - Tokens are 256-bit random values. Only their SHA-256 hash and a short prefix are stored.
  - OAuth sign-in isn't implemented; static request headers are the authentication method Claude supports for custom connectors on every plan.
- **Limits:**
  - 120 tool calls per minute per user.
  - Arguments are checked against each tool's schema before anything runs.
- **Security:**
  - Requests whose `Origin` header names another site are refused (`403`), the DNS-rebinding protection the MCP spec asks for.
- **Dependencies:** the server is about 300 lines in `src/mcp.js` and needs no new packages.
- **Tests:**
  - `test/mcp.test.js` (8 tests) covers:
    - authentication and revocation
    - the protocol edge cases above
    - viewer write-refusal, with nothing written
    - argument validation
    - `add_business` requiring a source, and merging duplicates
    - drafts never sending
    - tokens never stored or returned after creation
  - Interoperability was checked with the official MCP TypeScript client (`@modelcontextprotocol/sdk` 1.32.3) against a local server (`qa-audit/evidence/mcp-interop.txt`).
  - It has **not** yet been exercised from claude.ai itself against the live deployment. Do that after deploying (step 2a) and try a read-only question first.
