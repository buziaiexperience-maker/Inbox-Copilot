# 03 — Functional regression report

## Baseline, recorded before any audit change
| Suite | Command | Result | Evidence |
|---|---|---|---|
| SkipAlphaBuzi | `cd skipalphabuzi && npm test` | **64 pass / 0 fail** | `evidence/baseline-skipalphabuzi-tests.txt` |
| Root Inbox Copilot | `npm test` | **5 pass / 0 fail** | `evidence/baseline-root-tests.txt` |

No application code was changed during the audit. The baseline tests remain unchanged and still pass.

## After adding the audit suite
`npm test` reports **95 tests: 80 pass, 0 fail, 15 todo**.

The 15 "todo" tests are confirmed defects. Each asserts the correct behaviour and currently fails. node:test reports them separately, so CI stays green while each defect stays visible. Each one names its defect ID. None was weakened.

## Scenario results (`test/qa-audit.test.js`)
| Scenario | Test | Result |
|---|---|---|
| A: Discovery creates no fabricated data | A1 no provider → no records; A2 no invented email; A3 classification has basis and confidence | PASS ×3 |
| B: Engagement through a test email provider (recording stub; no real send) | B1 sent once, with unsubscribe link, List-Unsubscribe header and postal address; re-approve refused | PASS |
| | B2 concurrent approvals | **FAIL** (QA-007): 2 provider calls |
| | B3 provider error recovery | **FAIL** (QA-008) |
| C: Inbound replies | C1 pricing question → positive, signal, no auto-send | PASS |
| | C2 prompt-injection text cannot move a deal to won (rules path) | PASS |
| | C3, C4, C5 classifier opt-out, unsubscribe and referral handling | **FAIL** (QA-004, QA-003, QA-005) |
| D: Inbound to qualified lead | D1 form → lead, consent and SLA clock, no invented fields | PASS. Conversion to won is covered by `revenue.test.js` |
| E: White-label tenant | — | **NOT IMPLEMENTED** (no tenancy) |
| F: Mobile continuity | Responsive layout at 390 px on all 13 pages | PASS (web). Native/offline: **NOT IMPLEMENTED** |
| G: Failure recovery | OSM mirror fallback and Google unsupported-type recovery (`live.test.js`) | PASS. Provider send failure: **FAIL** (QA-008) |
| G: Geographic coverage | G1 50-mile Google radius | **FAIL** (QA-009) |
| H: Suppression | H1 forged token rejected; valid unsubscribe suppresses; nothing sent afterwards | PASS |
| | H2 links survive secret rotation | **FAIL** (QA-006) |
| Data integrity | I1, I2 social-profile and franchise merge | **FAIL** (QA-002) |
| | I3 whole-word industry keywords | **FAIL** (QA-011) |
| Privacy | P1 complete erasure | **FAIL** (QA-013) |
| | P2 user deactivation | **FAIL** (QA-014) |

## Not run, and why
| Item | Status | Reason |
|---|---|---|
| Production (skipalphabuzi.onrender.com) smoke test | NOT RUN | Not authorised to touch production. |
| Live OSM / Google Places calls | NOT RUN | No production keys in this environment. Covered by recorded fixtures. Production screenshots show OSM working. |
| Real email via Resend | NOT RUN | Real communications are prohibited. A recording stub is used. |
| Claude (Anthropic) paths: drafting, reply classification, assistant | NOT RUN | No API key in the audit environment. Only the rules fallbacks were evaluated. |
| Postgres DDL | NOT RUN | The runtime is SQLite only. |
| Long-duration soak / availability | NOT RUN | Short local runs cannot support availability claims. |
