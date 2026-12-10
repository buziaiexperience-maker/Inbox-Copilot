# Testing strategy

`npm test` runs every suite (about 2 minutes, mostly the real render). `npm run test:fast` skips the end-to-end render.

| Suite | What it proves |
|---|---|
| `core.test.js` | State machine rules, queue idempotency/backoff/dead-letter/leases, cost limits, time zones across DST, encryption, password hashing, log redaction |
| `agents.test.js` | Every agent's demo output matches its schema; trend URL-fabrication guard; fact-check downgrade and fail; request shape (json_schema, fallbacks, no sampling params); budget blocks before any API call; cost recorded on failure; QA override; analytics minimum sample; scoring |
| `publish.test.js` | Idempotent publishing (no double upload or publish), crash-after-upload dedupe by marker, partial failure without republishing, kill switch, demo content never to live platforms, transient retry, signed URLs; **contract tests** of the YouTube and Instagram adapters against local fake servers following the documented request/response shapes (token refresh, channel mismatch, quota, revoked token, container flow, account type) |
| `server.test.js` | Auth, cookies, rate limit, RBAC per role, CSRF header, kill switch roles, full-mode refusal, planning endpoints, illegal transitions, public media signing, secrets never in responses or stored in plain text |
| `workflow.test.js` | Budget waits without failing, provider outage → retries → FAILED → recovery → retry, pause/manual mode, reserve swap 3 h before a slot, reserve size, no duplicate topics in planning |
| `e2e.pipeline.test.js` | One episode from IDEA to VERIFIED: real TTS, real Chromium layers, real FFmpeg render, ffprobe checks (H.264 1080×1920 30 fps, AAC 48 kHz), loudness, captions, every output file, asset licenses and checksums, all gates, approval, scheduling, publishing to fake platforms exactly once |
| `studio.test.js` | The original script writer |

## What is NOT proven by tests
- Real YouTube, Instagram and Anthropic calls. The contract tests check the adapters against the documented API shapes, not against the live services. The first real proof is the dashboard's **Check** and **Private test upload** buttons, which record their results and gate fully autonomous mode.
- The Docker image build.
- Long-running scheduler behaviour over days.
