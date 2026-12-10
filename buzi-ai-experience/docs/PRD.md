# Product requirements — Buzi AI Experience content factory

## Problem
Buzi AI Experience publishes short, vertical comedy videos, hosted by Buzi and two robot characters, that teach one AI idea each. Making one a day by hand costs hours of research, writing, fact-checking, design, voice, editing and posting. The factory automates that pipeline while keeping a human in control of what goes out.

## Goals
1. Produce one original, accurate, funny 20–90 s vertical video per day for YouTube Shorts and Instagram Reels.
2. Keep 30 days planned and 7 evergreen episodes in reserve, so a provider outage never leaves a gap.
3. Never publish anything that failed a mandatory quality gate, and never publish the same video twice.
4. Stay inside hard daily, monthly and per-video budgets.
5. Learn from real analytics, and only when there is enough data.

## Non-goals
- No fake engagement, follower buying, ad spend or boosted posts.
- No browser automation to get around platform rules; official APIs only.
- No creating channels or accounts; it uses the existing ones it is authorized for.
- No impersonating real people; characters are original robots.

## Users
| Role | Can |
|---|---|
| Viewer | See everything, change nothing |
| Editor | Run stages, approve or reject episodes, pause production, **stop** publishing |
| Admin | Everything above, plus operating mode, budget, brand, platform accounts and **resuming** publishing |

## Operating modes
| Mode | Behaviour |
|---|---|
| Manual | Nothing runs on its own; an editor triggers each stage |
| **Semi-autonomous (default)** | Research to QA runs automatically; a person approves before anything is scheduled |
| Fully autonomous | Publishes after automated gates. Only an admin can enable it, only once every readiness check passes, and only after typing `ENABLE AUTONOMOUS PUBLISHING`. High-risk episodes (misinformation or copyright risk scored 7+) and AI-news episodes still wait for a person; so do undated reserve episodes until a slot is assigned |

## Episode lifecycle
`IDEA → RESEARCHED → SCRIPTED → FACT_CHECKED → STORYBOARDED → ASSETS_READY → RENDERED → QA_PASSED → APPROVED → SCHEDULED → PUBLISHED → VERIFIED → ANALYZED`, plus `FAILED`, `QUARANTINED` and `CANCELLED`. Rules are in `src/workflow/states.js`.

## Success metrics
Published on schedule (target ≥ 95% of days), 0 duplicate publications, 0 gate bypasses, monthly AI spend under budget, a rising 30-day average view duration and follows per video. Analytics conclusions need at least the minimum sample size, so early weeks report "not enough data".

## Out of scope for v1 (see BACKLOG.md)
A natural hosted voice, multi-node deployment, TikTok, A/B thumbnail testing and an approval queue in a mobile app.
