# Deployment

## Requirements
Node 22.5+ (built-in `node:sqlite`), FFmpeg 6+ with libx264, libass and loudnorm, espeak-ng, Chromium, the Inter font, a persistent disk and a public HTTPS URL (needed for Instagram). The Dockerfile installs all of these. **The Docker image build itself has not been run yet** (no Docker daemon was available while building this); run `docker build .` once before relying on it.

## Local
```bash
cd funny-ai-teaching-ai
npm install
npm run demo        # demo agents + fake platforms, http://localhost:4100 (set ADMIN_EMAIL/ADMIN_PASSWORD first)
npm test
```

## Render (render.yaml)
1. New Blueprint → this repo; root directory `funny-ai-teaching-ai`.
2. Enter `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PUBLIC_BASE_URL` (the service's https URL) and `ANTHROPIC_API_KEY`. `SESSION_SECRET` and `DATA_ENCRYPTION_KEY` are generated; **back up `DATA_ENCRYPTION_KEY`**, because losing it means reconnecting both platforms.
3. The persistent disk (`/data`) is required; without it every deploy wipes the database and media.
4. The plan needs about 2 GB RAM for rendering; the free plan is not enough.
5. Single instance only (see ADR-0003). Do not scale horizontally.

## Going live, in order
1. Start in **semi-autonomous** mode (the default) with `YOUTUBE_ENABLED=0` and `INSTAGRAM_ENABLED=0`. Let it plan and render; review the videos.
2. YouTube: create an OAuth client (Web) in Google Cloud with redirect `https://<host>/oauth/youtube/callback`, and enable YouTube Data API v3 and YouTube Analytics API. Set `YOUTUBE_CLIENT_ID/SECRET/CHANNEL_ID`, `YOUTUBE_ENABLED=1`. On Accounts: Connect channel → Check → Private test upload. Note: until Google verifies the app, uploads from unverified API projects may be locked to private, so request an audit before expecting public posts.
3. Instagram: a professional (Business/Creator) account linked to a Facebook Page and a Meta app with `instagram_content_publish` (requires Meta App Review). Set `INSTAGRAM_USER_ID`, `INSTAGRAM_ENABLED=1`, paste the long-lived token on Accounts → Check.
4. Approve episodes by hand for at least two weeks. Only then consider fully autonomous mode (Settings), which is refused until every readiness check passes.
