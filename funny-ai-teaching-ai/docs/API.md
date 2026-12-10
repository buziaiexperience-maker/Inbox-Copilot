# HTTP API

All `/api` routes need a session cookie (`POST /api/login`). State-changing requests must also send `x-fait-request: 1` (CSRF defence). Errors are `{ "error": "..." }` with 400 bad input, 401 not signed in, 402 budget reached, 403 wrong role, 409 illegal state change, 423 kill switch on.

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | /healthz | public | Liveness and database check |
| GET | /public-media/:episode/:file?exp&sig | public (signed) | Lets Meta fetch an approved Reel/cover; HMAC-signed, expiring, approved episodes only |
| POST | /api/login, /api/logout · GET /api/me | – | Session; 5 failures per 15 min per IP+email |
| GET | /api/status | viewer | Mode, kill switch, pause, pipeline counts, buffer, spend, readiness |
| GET | /api/agents | viewer | Agent registry with run stats |
| GET | /api/episodes · /api/episodes/:id | viewer | List / full detail (artifacts, gates, publications, history, costs) |
| GET | /api/calendar · /api/opportunities | viewer | 30-day calendar, reserve, ranked backlog |
| POST | /api/episodes/:id/advance · approve · reject · retry · date | editor | Run next stage, approve after QA, reject (regenerate or cancel), retry from last good state, set date |
| POST | /api/research · plan · reserve · tick | editor | Run planning steps or one worker pass now |
| POST | /api/analytics/collect · weekly · daily | editor | Analytics jobs |
| POST | /api/kill-switch | editor to stop, admin to resume | Blocks all publishing |
| POST | /api/pause | editor | Pauses AI and rendering work |
| POST | /api/mode | admin | manual / semi / full (full needs readiness + confirmation text) |
| GET · PUT | /api/settings · /api/settings/budget · /api/settings/brand | viewer · admin | Settings |
| GET | /api/costs · /api/logs · /api/assets | viewer | Spend, failures/audit/dead jobs, asset registry |
| POST | /api/jobs/:id/retry | editor | Requeue a dead job |
| GET | /media/:episode/:file | viewer | Preview outputs |
| GET | /api/accounts | viewer | Platform connection status (never secrets) |
| POST | /api/accounts/youtube/connect · GET /oauth/youtube/callback | admin | Google OAuth (state-checked) |
| POST | /api/accounts/instagram/token | admin | Store a long-lived token (encrypted) |
| DELETE | /api/accounts/:platform | admin | Disconnect |
| POST | /api/accounts/:platform/check · /api/accounts/youtube/test-upload | admin | Live connection check; private test upload |
| GET · POST | /studio, /studio/api/config, /studio/api/generate | viewer · editor | One-off script writer (budget-checked) |
