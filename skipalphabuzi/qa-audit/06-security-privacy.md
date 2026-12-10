# 06 — Security and privacy assessment

Scope: application code at `53bc1ef`, tested locally. No production systems were tested. This is not a penetration test of the hosting platform (Render) or of third-party providers.

## Tests executed
| Control | Test | Result |
|---|---|---|
| Route-level RBAC | `scripts/rbac-probe.js`: every `/api` route called as viewer and as rep (`evidence/rbac-probe.txt`); QA S1 | PASS. All 50+ mutating routes return 403 for viewers, except `/api/assistant` and `/api/notifications/read` (by design) |
| RBAC bypass | QA S2 | **FAIL** (QA-001). The assistant executes rep-level tools for viewers |
| Object-level authorisation | code review | By design, any rep may act on any lead. Acceptable for one small team; not for multi-tenant use |
| Session integrity | QA S3: forged body, bad signature, no cookie | PASS (401) |
| Session revocation | QA S4 | **FAIL** (QA-010) |
| CSRF | QA S5: form-encoded cross-site POST | PASS (415). Also protected by a SameSite=Strict cookie |
| SQL injection | QA S6: quotes, comments, `DROP`, `%`, backslash in search and filters | PASS. All queries are parameterised; table intact |
| Stored XSS | QA S10 plus `scripts/browser-audit.cjs`: payload submitted through the public form and rendered in Prospects, drawer, Today, Speed, Dashboard, Outreach | PASS. Not executed; shown as text |
| Webhook authentication | QA S7: wrong API key on all 4 webhooks | PASS (401). Svix signature verification is tested in `deliverability.test.js` |
| Login brute force and enumeration | QA S8 | PASS: identical errors; 429 after 10 attempts per IP. Per-account lockout missing (QA-019) |
| Security headers | QA S9 | **FAIL** (QA-012): no CSP or HSTS. `nosniff`, `Referrer-Policy` and `X-Frame-Options: DENY` are present |
| Prompt injection | QA C2 (reply text) | PASS on the rules path. Claude path NOT RUN |
| Dependencies | `npm audit` | 2 moderate, 0 high or critical (QA-018) |
| Secrets in the repository | `.env.example` holds empty placeholders; `.gitignore` excludes `.env` and data | PASS (manual review) |

## Privacy and data protection
| Topic | Finding |
|---|---|
| Encryption at rest | Contact email and phone use AES-256-GCM. **However**, `inbound_submissions.payload` stores the raw form (name, email, phone) in plaintext until the 180-day retention purge (QA-013) |
| Right to erasure | `/api/privacy/forget` deletes contacts and adds a suppression entry. It leaves the inbound payload, and possibly the name in outreach bodies and reply text (QA-013) |
| Opt-out durability | Suppression lookups depend on `DATA_ENCRYPTION_KEY`, and unsubscribe links depend on `SESSION_SECRET`. Changing either silently weakens opt-out handling (QA-006, QA-020) |
| Reply-based opt-outs | Not reliably detected (QA-003) |
| Retention | Contact PII for non-customers is purged after 365 days, and raw inbound after 180 days (daily job) |
| Audit log | All successful mutations and logins are recorded with redaction of password, email, phone and token fields |
| Data sources | OSM (ODbL attribution required on public display), Google Places (Terms restrict storage or caching of most fields beyond 30 days, except place IDs). **Retention of Google-sourced fields was not verified against Google's current terms. Legal review recommended.** |
| Identity lifecycle | No user deactivation, password change, password reset or MFA (QA-014) |

## Legal notes, not legal advice
CAN-SPAM requires honouring opt-out requests within 10 business days. The link mechanism complies, but reply opt-outs (QA-003) and secret rotation (QA-006/020) are gaps. If contacts may include EU or UK residents, GDPR and UK GDPR apply to cold B2B outreach, and erasure completeness matters. Have counsel review before scaling.
