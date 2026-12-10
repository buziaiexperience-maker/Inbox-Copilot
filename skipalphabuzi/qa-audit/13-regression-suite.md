# 13 — Automated regression suite

| Asset | Purpose | Run |
|---|---|---|
| `test/*.test.js` (8 files, 95 tests) | Unit, integration and scenario tests; in-memory DB; no network | `cd skipalphabuzi && npm test` |
| `test/qa-audit.test.js` (31 tests) | Audit scenarios A–H, security and privacy; 15 known-defect tests marked `todo: 'QA-xxx'` | included in `npm test` |
| `qa-audit/scripts/rbac-probe.js` | Calls every `/api` route as viewer and rep; prints the matrix | `node --no-warnings qa-audit/scripts/rbac-probe.js` |
| `qa-audit/scripts/ai-eval.js` + `qa-audit/eval/*.json` | Classifier accuracy on labelled samples | `node --no-warnings qa-audit/scripts/ai-eval.js` |
| `qa-audit/scripts/scale-test.js N` | Latency at N synthetic leads, plus a concurrency burst | `node --no-warnings qa-audit/scripts/scale-test.js 100000` |
| `qa-audit/scripts/browser-audit.cjs` | axe accessibility, mobile overflow, stored XSS (needs a local demo server and axe-core) | see the script header |
| `qa-audit/ci/skipalphabuzi-ci.yml` | Proposed CI gate | copy to `.github/workflows/` (not activated by the audit) |

## Rules for the known-defect tests
- A `todo` test asserts the **correct** behaviour. When the fix lands, the test starts passing. Then remove the `todo` option so that any future regression fails CI.
- Do not edit an assertion to make a `todo` test pass.
- `npm test` must report `fail 0`. The `todo` count should only go down.

## Release gate (proposed)
1. `npm test`: 0 failures.
2. No new `todo` without a defect ID.
3. `npm audit --audit-level=high`: clean.
4. RBAC probe: no viewer mutation returns 2xx except the two documented routes.
5. Before a commercial release: P1 defects closed, and axe reports zero critical or serious violations.
