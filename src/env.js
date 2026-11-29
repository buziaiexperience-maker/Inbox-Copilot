// Load .env from the project folder (not wherever the terminal happens to be),
// and let it override any stray/empty variables already set in Windows.
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENV_PATH = path.join(ROOT, '.env');

const result = dotenv.config({ path: ENV_PATH, override: true });

// Trim stray spaces/quotes people paste in by accident
for (const k of ['ANTHROPIC_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'GMAIL_QUERY']) {
  if (process.env[k]) process.env[k] = process.env[k].trim().replace(/^["']|["']$/g, '');
}

export function envReport() {
  const key = process.env.ANTHROPIC_API_KEY || '';
  return {
    envFile: fs.existsSync(ENV_PATH) ? ENV_PATH : `MISSING: ${ENV_PATH}`,
    envLoadError: result.error ? result.error.message : null,
    anthropicKey: key ? `loaded (${key.slice(0, 7)}…${key.slice(-4)}, ${key.length} chars)` : 'MISSING',
    googleClientId: process.env.GOOGLE_CLIENT_ID ? 'loaded' : 'MISSING',
    gmailQuery: process.env.GMAIL_QUERY || '(default)'
  };
}
