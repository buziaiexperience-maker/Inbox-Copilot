# Backlog (prioritised)

## P0 — before the first public post
1. Run a live connection check and a private test upload on the real YouTube channel; record the evidence.
2. Run one live end-to-end episode with `ANTHROPIC_API_KEY` in semi mode and review it by hand.
3. Build and run the Docker image; deploy with a persistent disk.
4. Instagram AI-content disclosure (caption line and/or platform label), then a live container test after Meta App Review.

## P1 — quality
5. Natural hosted TTS provider behind `ttsProvider` (keep espeak-ng as offline fallback), with per-character voices and a license record.
6. Thumbnail and hook A/B ideas from analytics (needs sample size first).
7. Dashboard: side-by-side script/video review with per-scene comments feeding regeneration.
8. Backups of `/data` on a schedule.

## P2 — scale
9. Postgres + advisory locks for multi-instance (ADR-0003).
10. Separate render worker.
11. TikTok via its official Content Posting API.
12. Alerting (email/Slack) on FAILED, QUARANTINED, budget and kill-switch events.
