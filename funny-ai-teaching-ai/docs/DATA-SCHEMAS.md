# Data schemas

## Database (SQLite, `src/db.js`)
| Table | Holds |
|---|---|
| settings | mode, kill_switch, paused, budget, brand, integration checks, audience insights |
| series | recurring series (name, category) |
| opportunities | ranked topic backlog with sub-scores and evidence |
| episodes | one row per video: id `FAIT-YYYYMMDD-NNN`, series, number, objective, humor, date, state, regenerations, evergreen flag, previous/next links |
| artifacts | versioned JSON per episode and kind (plan, comedy, script, factcheck, storyboard, timeline, qa, promotion, gates, feedback …) |
| transitions | every state change with actor and reason |
| jobs | queue: unique key, attempts, run_after, status (queued/running/done/dead), lease |
| locks | lease locks per episode |
| costs | every paid call: agent, provider, model, units, USD, episode |
| assets · asset_usage | every generated or external file: license, commercial-use flag, sha256, source |
| publications | one row per (episode, platform): status, remote id, container id, attempts, detail |
| metrics | platform metrics snapshots |
| credentials | AES-256-GCM encrypted tokens |
| users · login_attempts | accounts (scrypt hashes) and rate limiting |
| audit_log | every human and system action |
| agent_runs | every agent call |

## Agent output schemas (`src/schemas/index.js`)
TREND, AUDIENCE, PLAN, COMEDY, SCRIPT, FACTCHECK, STORYBOARD, QA, PROMOTION, ANALYTICS, PRODUCER. All are strict JSON Schemas (`additionalProperties: false`, enums for categories, humor mechanisms, audiences, speakers, purposes, layouts, transitions, icons, SFX and music moods).

## Script contract (`src/workflow/contract.js`)
Each rendered episode writes `script.json` and `script.md` with: episode ID, series, number, title, objective, audience, humor mechanism, hook, problem, explanation, analogy, payoff, CTA, the full dialogue with speakers, scene-by-scene visuals, on-screen text, captions, verified claims with sources, duration, platform metadata, next-episode teaser, assets and their licenses.

## Output package per episode (`data/media/<id>/`)
`master.mp4`, `youtube_short.mp4`, `instagram_reel.mp4`, `clean.mp4` (no captions), `captions.srt`, `captions.vtt`, `captions.ass`, `cover.jpg` (1080×1920), `thumbnail.jpg` (1280×720), `manifest.json`, `production-report.md`, `script.json`, `script.md`.
