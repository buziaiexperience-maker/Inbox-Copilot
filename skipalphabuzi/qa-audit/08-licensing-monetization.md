# 08 — Licensing and monetisation assessment

## Product licensing and billing
**NOT IMPLEMENTED.** There are no plans, seat limits, usage metering, trials, payment provider or licence keys.

**Usable building blocks:**
- The `costs` table already logs provider spend (Google Places, AI).
- `agent_runs` and `outreach` give usage counts that could feed metering.

## Third-party licence obligations (must be resolved before reselling)
| Component / data | Licence or terms | Obligation | Status |
|---|---|---|---|
| OpenStreetMap data | ODbL 1.0 | Attribution wherever data is shown publicly; share-alike if a derived *database* is distributed | Map tiles show attribution. **Reselling OSM-derived lead lists may trigger share-alike. Needs legal review** |
| Google Places API | Google Maps Platform Terms | Restrictions on caching and storing content (place IDs exempt), on displaying it off Google maps, and on attribution | **Not verified.** The app stores names, addresses and phones indefinitely. Needs legal review before commercial use |
| Leaflet, leaflet.heat | BSD-2 / MIT | Keep notices | OK (served from node_modules) |
| Express, compression, dotenv, node-cron, Anthropic SDK | MIT | Keep notices | OK |
| Repository licence | Root `LICENSE` (Inbox Copilot) | Confirm it is the licence intended for SkipAlphaBuzi before selling | Owner decision |

## Monetisation model options (not guarantees)
Per-seat SaaS, per-territory subscription, setup fee plus monthly fee for agencies, or usage-based pricing on discovery and enrichment credits. Pricing and conversion assumptions are business decisions. The audit makes no revenue or conversion claims.

## Minimum to charge money
1. Stripe (or similar) checkout and webhook.
2. A plan entity with limits (seats, territories, monthly discovery and sends) enforced server-side.
3. Metering from existing tables.
4. Terms of service, privacy policy and DPA.
5. The data-licensing review above.

Until multi-tenancy exists (report 07), billing is per deployment.
