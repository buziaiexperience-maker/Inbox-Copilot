# 11 — Integration health

| Integration | Purpose | How verified | Status | Failure handling |
|---|---|---|---|---|
| OpenStreetMap Overpass (4 mirrors) | Free business discovery | Recorded-response fixtures and mirror fallback (`live.test.js`). Production user screenshot: 75 found via maps.mail.ru | PASS (fixtures). Live: NOT RUN here | Falls back across mirrors; readable error messages; 180 s timeout. Public mirrors are best-effort with no SLA |
| Google Places API (New) | Better-coverage discovery | Fixtures: unsupported-type self-healing, cost logging (`live.test.js`); QA G1 | PARTIAL | 20 results per run, radius ≤ 31 mi (QA-009). Billing is estimated at list price (QA-021) |
| ZIP geocoding | Territory centres | Static centroid table plus live lookup when OSM is enabled | PASS (table) | An unknown ZIP gives a clear error |
| Resend email API | Sending | Recording stub (QA B1). No real send | PASS (stub) | Double-send race (QA-007); failure strands the message (QA-008) |
| Resend webhooks (Svix) | Bounces and complaints | Signed and unsigned test payloads (`deliverability.test.js`); wrong key → 401 (QA S7) | PASS | Circuit breaker pauses sending above 2% bounce or 0.1% complaint |
| DNS (MX/SPF/DKIM/DMARC) | Email verification, domain health | Fake resolver (`deliverability.test.js`) | PASS | A DNS outage yields "unknown", not "invalid" (gmail.com probe) |
| Anthropic Claude | Drafting, reply classification, assistant | Not available | NOT RUN | Falls back to rules when there is no key or on error (`ai.withFallback`). Rules quality: report 04 |
| Inbound webhooks (`/webhooks/signals`, `/booking`, `/email-reply`) | n8n, Zapier, Clay, calendar | `core.test.js`, QA S7 | PASS | API key with timing-safe compare; 200-item cap |
| Website embed (`embed.js`), landing pages | Inbound capture | `sla.test.js`, QA S10 | PASS | Public rate limit 20/min per IP |
| Render hosting | Runtime, disk at /data | Not tested (production off limits) | NOT RUN | Go-live checklist detects a missing persistent disk |
| CRM (HubSpot/Salesforce), calendar OAuth, SMS, payments | — | — | NOT IMPLEMENTED | Generic webhooks and CSV export only |

**Monitoring gap:** there is no external uptime check, error tracking (e.g. Sentry) or alerting on provider failure rates beyond in-app notifications.
