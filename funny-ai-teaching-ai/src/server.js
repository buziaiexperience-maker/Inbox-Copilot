import 'dotenv/config';
import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { generateScript, parseRequest, liveAvailable, LENGTHS, AUDIENCES, HUMOR, DEFAULT_TEACHER, DEFAULT_STUDENT } from './script.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PER_HOUR = Number(process.env.GEN_PER_IP_HOUR || 20);

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20kb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");
    next();
  });
  app.use(express.static(path.join(here, '..', 'public')));

  app.get('/healthz', (req, res) => res.json({ ok: true }));
  app.get('/api/config', (req, res) =>
    res.json({
      live: liveAvailable(),
      lengths: Object.fromEntries(Object.entries(LENGTHS).map(([k, v]) => [k, v.label])),
      audiences: AUDIENCES,
      humor: HUMOR,
      teacher: DEFAULT_TEACHER,
      student: DEFAULT_STUDENT
    })
  );

  const hits = new Map();
  app.post('/api/generate', async (req, res) => {
    const now = Date.now();
    const recent = (hits.get(req.ip) || []).filter((t) => now - t < 3600_000);
    if (liveAvailable() && recent.length >= PER_HOUR) {
      return res.status(429).json({ error: 'Hourly limit reached. Try again later.' });
    }
    recent.push(now);
    hits.set(req.ip, recent);
    try {
      res.json(await generateScript(parseRequest(req.body)));
    } catch (err) {
      let status = err.status && err.status < 500 ? err.status : 500;
      let message = err.status ? err.message : 'Something went wrong writing the script.';
      if (err instanceof Anthropic.AuthenticationError) message = 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.';
      else if (err instanceof Anthropic.RateLimitError) { status = 429; message = 'The AI is busy right now. Try again in a minute.'; }
      else if (err instanceof Anthropic.APIError) message = `The AI service returned an error (${err.status ?? 'network'}).`;
      if (status >= 500) console.error(err);
      res.status(status).json({ error: message });
    }
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4100);
  createApp().listen(port, () =>
    console.log(`Funny AI Teaching AI on http://localhost:${port} (${liveAvailable() ? 'live AI' : 'demo mode: no API key'})`)
  );
}
