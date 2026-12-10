# 10 — Performance and scalability report

**Environment:** local container, 4 vCPU, Node 22, SQLite (node:sqlite), synthetic leads (`is_demo=1`, `.example` domains).
- The load generator ran **in the same process** as the server, so concurrency numbers are pessimistic for CPU but are a fair indicator of event-loop saturation.
- These are short runs on non-production hardware. They make **no availability or production-capacity claim**.

Script: `qa-audit/scripts/scale-test.js N`. Evidence: `evidence/scale-10k.txt`, `evidence/scale-100k.txt`.

## Single-request latency (median of 3)
| Endpoint | 10k leads | 100k leads | Payload at 100k |
|---|---|---|---|
| `/api/leads?limit=100` | 68 ms | 554 ms | 31 KB |
| `/api/leads` with text search | 60 ms | 560 ms | 32 KB |
| `/api/pipeline` | 54 ms | 732 ms | 103 KB |
| `/api/dashboard` | 87 ms | 1,063 ms | 12 KB |
| `/api/today` | 17 ms | 159 ms | 3 KB |
| `/api/geo` (map) | 74 ms | 854 ms | **20.5 MB** |
| `/api/revenue` | 68 ms | 942 ms | 2 KB |
| `/api/data-quality` | 81 ms | 1,067 ms | 10 KB |
| `/api/export/leads.csv` | 89 ms | 1,151 ms | 15.9 MB |

## Concurrency burst
| Load | 10k leads | 100k leads |
|---|---|---|
| 20 users × 5 list requests | 17 req/s, p50 1.2 s, **p95 1.9 s** | 2 req/s, p50 9.4 s, **p95 18.2 s** |
| 10 users × 3 dashboard requests | 12 req/s, p95 0.84 s | **connection reset**: the run aborted |

Memory: RSS rose from 75 MB to 283 MB during the 10k burst.

## Bottleneck
Most read endpoints `SELECT` every lead (with joins) and filter, sort or aggregate in JavaScript. Cost grows linearly with total leads, not with page size. The single Node event loop then serialises concurrent requests. SQLite itself is not the limit at these sizes: the bulk insert of 100k rows took 1.3 s.

## Front end (local, demo data of about 300 leads)
- Every page rendered in about 300 ms after navigation, local network, with no JavaScript errors.
- Leaflet is lazy-loaded; assets are compressed and content-hashed. These were verified in an earlier session and are covered by `today.test.js`.
- **Production LCP was NOT RUN** (no production testing). Measure with PageSpeed Insights on the live URL.

## Capacity guidance (indicative)
| Scale | Assessment |
|---|---|
| ≤ 10k leads, ≤ 5 concurrent users (current use) | Adequate |
| 10k–50k leads or 10+ concurrent users | Noticeable slowness; the map payload becomes multi-MB |
| ≥ 100k leads or multi-customer SaaS | **Not adequate** (QA-016). Needs SQL-side filtering and aggregation, pagination everywhere, a clustered map API, cached aggregates and Postgres |
