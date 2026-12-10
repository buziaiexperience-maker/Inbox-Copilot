# ADR-0005: Demo agents and fake platforms are never evidence
Status: accepted

**Context.** The pipeline must be developed and tested without spending money or touching real accounts, but placeholder output must never be mistaken for working integrations.
**Decision.** Without an API key, agents return deterministic demo content marked `contentMode: demo`; the publisher refuses to send demo content to a live adapter. Fake platform adapters (`PUBLISH_ADAPTERS=mock`) are disabled in production and labelled "Mock adapter" on the dashboard. Fully autonomous mode requires a live AI provider, a real connected platform and a confirmed private test upload.
**Consequences.** Tests are fast and free, and the dashboard always shows what is real.
