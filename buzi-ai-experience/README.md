# Buzi AI Experience — content factory

An automated studio for **Buzi AI Experience**: short, vertical AI-explainer videos in Buzi's gold-and-black style, where two robots, Professor Circuit and Lil Byte, teach one AI idea at a time, optionally with Buzi (or his consented AI clone) in a corner circle. It researches topics, plans a 30-day calendar, writes and fact-checks scripts, storyboards, voices, renders and quality-checks each video, then schedules it on YouTube Shorts and Instagram Reels through their official APIs, and reads the analytics back.

A person stays in charge: by default every video waits for approval, any failed quality gate blocks publishing, and a kill switch stops everything.

> **Status.** The full pipeline runs end to end with demo AI and fake platforms, and produces real 1080×1920 videos. Live Anthropic, YouTube and Instagram calls are implemented and contract-tested against fakes, **but have not been run against the real services yet.** See `docs/PROVIDERS.md` and `docs/BACKLOG.md` (P0).

## Quick start
```bash
npm install
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='choose-a-long-one' npm run demo
# open http://localhost:4100 → Overview → Research topics → Plan calendar → Run production step
npm test        # all suites, ~2 min (includes a real render)
```
Needs Node 22.5+, FFmpeg, espeak-ng, Chromium (`CHROMIUM_PATH`) and the Inter font. Configuration: `.env.example`.

## What's inside
| | |
|---|---|
| Dashboard (`/admin`) | Overview and emergency controls, calendar, episodes with video preview, gates and history, backlog, agents, costs, logs, assets, accounts, settings |
| Script studio (`/studio`) | The original one-off comedy script writer, now behind login |
| Pipeline | IDEA → RESEARCHED → SCRIPTED → FACT_CHECKED → STORYBOARDED → ASSETS_READY → RENDERED → QA_PASSED → APPROVED → SCHEDULED → PUBLISHED → VERIFIED → ANALYZED |
| Outputs per episode | master, YouTube Short, Instagram Reel, clean version, SRT/VTT, cover, thumbnail, script (JSON + Markdown), manifest, production report |

## Documentation
[PRD](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Agents](docs/AGENTS.md) · [API](docs/API.md) · [Data schemas](docs/DATA-SCHEMAS.md) · [Prompt registry](docs/PROMPTS.md) · [Brand](docs/BRAND.md) · [Content policy](docs/CONTENT-POLICY.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) · [Testing](docs/TESTING.md) · [Runbooks](docs/RUNBOOKS.md) · [Cost model](docs/COST-MODEL.md) · [Providers](docs/PROVIDERS.md) · [Traceability](docs/RTM.md) · [Backlog](docs/BACKLOG.md) · [ADRs](docs/adr/)
