# 07 — White-label and multi-tenant readiness

**Status: NOT IMPLEMENTED.** The application is single-tenant: one database, one company profile and one set of settings per deployment.

Evidence from the code (`src/db.js`): no table has a tenant or organisation column. Settings are global rows. Users have a single global role. Branding (company name, sender) is a single settings group. Scenario E (white-label tenant) could not be executed.

## Options
| Option | Effort (indicative) | Isolation | Notes |
|---|---|---|---|
| **A. One deployment per client** (works today) | Low: duplicate the Render service, disk and env vars | Strong (separate DB and process) | Cost grows per client; updates are rolled out to each service; no central admin. Suitable for 1–10 clients |
| B. Shared app with `org_id` on every table | High: every query, index, cache, file path, scheduler job and webhook route needs an org scope | Logical: one missed `WHERE` leaks data | Needs Postgres with row-level security, automated cross-tenant leak tests and per-tenant encryption keys |
| C. Schema or database per tenant on Postgres | Medium-high | Strong | Simpler leak story than B; migrations run per tenant |

## Minimum white-label requirements not met
Custom domain per tenant, logo and colours, per-tenant sender domains and DNS checks, tenant-scoped API keys and webhooks, tenant admin versus platform admin, per-tenant suppression and audit export, and tenant data export and deletion.

**Recommendation:** use Option A for the first paying clients. Choose B or C only once there are more than about 10 clients, and only after QA-016 (scale) and QA-014 (identity) are fixed.
