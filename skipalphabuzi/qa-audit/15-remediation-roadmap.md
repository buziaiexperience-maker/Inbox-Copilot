# 15 — Remediation roadmap

Effort estimates are rough engineering days for one developer familiar with the codebase. They are not commitments.

## Phase 1: make own-business use safe (about 4–6 days)
| Order | Defect | Fix | Est. |
|---|---|---|---|
| 1 | QA-003, QA-004 | Opt-out and negation rules before positive rules; suppress on reply opt-outs; low confidence → human review | 1 |
| 2 | QA-007, QA-008 | Atomic claim before sending, idempotency key, `send_failed` with retry | 0.5 |
| 3 | QA-001 | Role checks inside the assistant's tools | 0.5 |
| 4 | QA-002 | Exclude social and builder hosts from domain dedupe; require name or proximity as well; merge log | 1 |
| 5 | QA-013 | Encrypt the inbound payload; full erasure across tables | 1 |
| 6 | QA-006, QA-020 | Dedicated persisted unsubscribe secret; startup check that suppression hashes still match | 0.5 |
| 7 | QA-012 | CSP and HSTS headers | 0.25 |

**Exit criterion:** the `todo` flags on C3, C4, B2, B3, S2, I1, I2, P1 and H2 are removed and the tests pass.

## Phase 2: team-ready (about 5–8 days)
- **QA-014, QA-010:** user deactivation, password change and reset, server-side sessions with revoke, optional TOTP for admins.
- **QA-009:** tiled discovery; coverage reported in the summary.
- **QA-011, QA-015:** whole-word keywords, negative keywords, honest "basis" labels.
- **QA-017:** contrast tokens, labels and `<main>`; target zero critical or serious axe violations.
- **QA-005:** richer reply intents (referral, timing, budget, info, pricing).
- **Monitoring:** external uptime check plus error tracking; activate the CI gate (`qa-audit/ci`).
- **Evaluation:** a human-labelled set of real replies and records (report 04); evaluate the Claude path.

## Phase 3: commercial (about 4–8 weeks)
- **QA-016:** SQL-side filtering and aggregation, a clustered map API, Postgres migration.
- **Multi-tenancy** (report 07), billing and plans (report 08), legal review of Google and OSM data use, ToS and DPA.
- **Contact enrichment provider, CRM, calendar and inbox sync** (report 05).
- **PWA** (manifest, service worker, push), then consider a native app.
- **Long-duration soak and load test** on production-like infrastructure before any availability claim.

## Backlog population
The defect register is ready to import as GitHub issues (one per QA-ID, labelled by severity). **Not done:** creating issues was not authorised in this audit.
