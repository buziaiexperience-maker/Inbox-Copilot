# External providers

| Provider | Used for | Status | Needs |
|---|---|---|---|
| Anthropic API | All AI agents, web search | Implemented; request shape unit-tested with a fake client. **Not yet called live from this codebase.** | `ANTHROPIC_API_KEY` |
| YouTube Data API v3 + Analytics v2 | Upload, schedule, thumbnail, playlist, status, metrics | Implemented; contract-tested against a fake server. **Not yet tested against the live API.** | Google OAuth client, existing channel ID, app verification for public uploads |
| Instagram Graph API (Content Publishing) | Reels container, publish, insights | Implemented; contract-tested against a fake server. **Not yet tested against the live API.** | Professional account, Meta app with `instagram_content_publish` approved, public https host |
| espeak-ng | Voice | Working (used in e2e test). Robotic placeholder quality. | apt package |
| FFmpeg | Rendering, audio, captions | Working (e2e test) | apt package |
| Chromium (via playwright-core) | Brand graphics layers | Working (e2e test) | `CHROMIUM_PATH` |
