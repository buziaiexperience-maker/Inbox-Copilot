# Funny AI Teaching AI

**Comedy explainer scripts for faceless YouTube videos.** One AI character teaches a real topic, the other AI gets it hilariously wrong, and by the end the viewer actually understands it.

Type a topic and get a ready-to-produce video plan:

| Tab | What you get |
|---|---|
| **Script** | A 5-second hook, then scene-by-scene dialogue between the teacher AI and the student AI, with delivery notes for text-to-speech, plus key takeaways |
| **Production** | Character sheets (personality, voice, look), and for every scene the on-screen visual, text overlay, sound effects and a copy-ready image/video-generator prompt |
| **YouTube** | 5 title options (with character counts), description, tags, thumbnail text and image prompt, pinned comment |
| **Shorts** | A stand-alone 30–45 second vertical cut |

Downloads: **voiceover .txt** (for a TTS tool or teleprompter), **captions .srt** (timed from each scene's length) and the **full .json**. Your last 10 scripts are kept in the browser.

![Script view](docs/screenshots/script.png)
![Production view](docs/screenshots/production.png)

## Quick start

```bash
cd funny-ai-teaching-ai
npm install
npm run demo     # http://localhost:4100, sample script, no API key needed
npm test
```

For real scripts, copy `.env.example` to `.env`, set `ANTHROPIC_API_KEY`, then `npm start`.

## Options

- **Length:** Short (60s), Standard (3 min), Deep dive (8 min)
- **Audience:** kids, beginners, intermediate, advanced
- **Humor style:** silly, deadpan, chaotic, wholesome, sarcastic
- **Characters:** defaults are *Professor Circuit* (overconfident teacher bot) and *Lil Byte* (literal-minded student bot); rename them to make the channel yours
- **Notes:** running gags, points to cover, a call to action

## How it works

`POST /api/generate` sends your choices to Claude (`claude-opus-5-5` by default; override with `ANTHROPIC_MODEL`) with a JSON schema for structured output, so every script comes back in the same shape. The writing rules require the teaching to be correct (every misunderstanding gets corrected), TTS-friendly lines, consistent character visuals, and brand-safe, family-friendly content. If the model declines a request, a fallback model retries it (server-side fallbacks). Without an API key the app returns a sample script so everything can be tried.

| Setting | Default | Meaning |
|---|---|---|
| `ANTHROPIC_API_KEY` | none | Turns on live AI scripts |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Model to use |
| `MOCK` | `0` | `1` forces demo mode |
| `PORT` | `4100` | Web port |
| `GEN_PER_IP_HOUR` | `20` | Live generations per visitor per hour |

## Deploy

Docker: `docker build -t funny-ai . && docker run -p 4100:4100 --env-file .env funny-ai`

Render: `render.yaml` in this folder (root directory `funny-ai-teaching-ai`); set `ANTHROPIC_API_KEY` in the dashboard.

## What it doesn't do (yet)

It writes the video; it doesn't render it. Generating voices, images and the final edit is up to your tools of choice (the prompts, voiceover file and captions are made to drop into them).
