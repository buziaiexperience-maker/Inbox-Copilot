# Requirements traceability matrix

Status: **Done** = implemented and covered by an automated test. **Built, untested live** = implemented and tested against fakes only. **Partial** = some of the requirement is missing (see note). **Not started**.

| Requirement | Implementation | Tests | Status |
|---|---|---|---|
| 17 agents with structured, schema-validated outputs | `src/agents/index.js`, `src/schemas/index.js`, `src/agents/llm.js` | agents | Done (demo); live calls untested |
| Deterministic orchestrator, state machine incl. FAILED/QUARANTINED/CANCELLED, retries | `src/workflow/{states,orchestrator,queue}.js` | core, workflow, e2e | Done |
| Content intelligence without fabricated trends | `trendIntelligence` URL guard, evergreen downgrade | agents | Done (guard); live search untested |
| Ranked backlog with weighted scoring | `scoreOpportunity`, `opportunities` table | agents, server | Done |
| 30-day calendar, 7-day evergreen buffer, reserve swap | `planCalendar`, `ensureReserve`, `fillGaps`, scheduler | workflow, server | Done |
| Episode identity, series, numbering, teaser | `createEpisode`, `series` | e2e | Done |
| Script contract (JSON + Markdown) | `src/workflow/contract.js` | e2e | Done |
| Brand identity, rich layouts, word-by-word captions | `src/brand.js`, `src/render/templates.js`, `captions.js` | e2e, visual check | Done |
| Asset registry with license and checksum | `src/media/assets.js` | e2e, publish | Done |
| Voice with pronunciation dictionary; captions timed from real audio | `src/media/tts.js`, `captions.js` | e2e | Done (robot voice; see ADR-0004) |
| 1080×1920 H.264/AAC 48 kHz 30 fps; master/Shorts/Reels/clean/SRT/VTT/cover/thumbnail/manifest/report | `src/render/renderer.js`, `profiles.js` | e2e (ffprobe) | Done |
| Loudness −14 LUFS, true peak | renderer loudnorm + gate | e2e | Done |
| YouTube official API, OAuth, scheduling, channel check, no channel creation | `src/publish/youtube.js` | publish (fake server) | Built, untested live |
| Instagram official API, Reels, quota, professional account | `src/publish/instagram.js` | publish (fake server) | Built, untested live |
| Never publish twice; no republish on partial failure | `publishService`, unique (episode, platform), marker dedupe | publish, e2e | Done |
| Report success only after platform confirms | `verify` stage polls status | publish, e2e | Done against fakes |
| Promotion engine, no fake engagement or ad spend | `promotion` agent; no ad/engagement code exists | agents | Done |
| Analytics with minimum evidence | `src/analytics/collector.js`, `analyticsInsights` | agents | Partial: collection untested live |
| Admin dashboard, three modes, full mode needs explicit activation | `public/admin`, `setMode` readiness + confirm | server, browser smoke test | Done |
| Encrypted secrets, RBAC, CSRF, audit log, prompt-injection defence | `src/lib/crypto.js`, `src/auth.js`, `log.js`, `UNTRUSTED_NOTE` | core, server | Done |
| Cost governance with hard limits | `src/cost.js`, budget checks before calls | core, agents, workflow | Done |
| QA gates block publication on any mandatory failure | `src/workflow/gates.js`, QA stage | e2e | Done |
| Observability and kill switch | logs, `agent_runs`, `audit_log`, Logs page, kill switch | publish, server | Done |
| America/New_York with DST | `src/lib/time.js` | core | Done |
| Docs, ADRs, RTM, backlog | `docs/` | – | Done |
| Instagram AI-content disclosure | – | – | Not started (BACKLOG) |
| Multi-node / HA | – | – | Not started (ADR-0003) |
