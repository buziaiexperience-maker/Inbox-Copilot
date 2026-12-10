# Architecture

One Node 22 process (Express plus a scheduler loop), SQLite in WAL mode, local files for media. External: Anthropic API (agents), FFmpeg plus Chromium (rendering), espeak-ng (voice), YouTube Data API and Instagram Graph API (publishing).

```
            ┌──────────── scheduler (America/New_York, DST-aware) ────────────┐
            │ 06:00 research → plan │ 07:00 brief │ every tick: stage jobs   │
            └───────────────┬────────────────────────────────────────────────┘
                            ▼
 admin dashboard ──► Express API ──► orchestrator ──► job queue (idempotent keys, backoff, dead-letter, leases)
   (RBAC, CSRF)                         │
                                        ├─► AI agents (src/agents) ── llm client: schema-validated, budget-checked, logged
                                        ├─► media: TTS, SFX/music synthesis, asset registry (license + sha256)
                                        ├─► render: Chromium layers → FFmpeg motion, captions, mix, encode
                                        ├─► gates: technical + editorial QA
                                        └─► publisher: YouTube / Instagram adapters (idempotent per episode+platform)
                                                │
                                   SQLite: episodes, artifacts (versioned), transitions, jobs, locks,
                                           costs, assets, publications, metrics, credentials (AES-GCM), audit_log
```

## Key decisions
- **Deterministic orchestrator, AI workers.** Agents only return JSON validated against strict schemas (`src/schemas`). Only the orchestrator changes state, and only along allowed transitions.
- **Every external side effect is idempotent.** Stage jobs have unique keys; publications are keyed by (episode, platform); YouTube uploads carry a hidden marker so a lost response never causes a second upload.
- **Fail closed.** If the budget is exhausted, work waits. A failed gate blocks publishing. The kill switch blocks every publishing call. Demo content can never reach a live adapter.
- **Untrusted input is data.** Web pages, comments and search results are wrapped and labelled as untrusted in every prompt, and cited URLs must come from searches actually run.

## Modules
| Path | Responsibility |
|---|---|
| `src/config.js` | All configuration from the environment |
| `src/db.js` | Schema and helpers |
| `src/agents/` | 17 agents (11 AI, 6 deterministic services), LLM client, demo seeds |
| `src/workflow/` | State machine, queue, orchestrator, gates, script contract |
| `src/media/` | TTS, sound synthesis, asset registry, FFmpeg helpers |
| `src/render/` | Brand templates, Chromium layers, captions, platform profiles, renderer |
| `src/publish/` | YouTube, Instagram, mock adapters, publishing service, signed media URLs |
| `src/analytics/` | Metric collection, weekly review, daily summary |
| `src/scheduler.js` | Daily and weekly jobs |
| `src/server.js`, `src/auth.js`, `public/admin` | API and dashboard |
| `src/studio.js`, `public/studio` | The original one-off script writer, now behind login |

## Limits (see ADRs)
Single node only: locks live in SQLite (ADR-0003). The voice is a robot placeholder (ADR-0004). Rendering uses FFmpeg plus Chromium rather than Remotion (ADR-0002).
