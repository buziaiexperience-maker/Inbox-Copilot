// Environment + runtime configuration. Loads .env from the app folder.
import dotenv from 'dotenv';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(ROOT, '.env') });

const env = process.env;
const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));

export const config = {
  port: Number(env.PORT || 4000),
  dataDir: env.DATA_DIR || path.join(ROOT, 'data'),
  // DEMO=1 seeds clearly labeled synthetic data and enables the synthetic provider.
  demo: bool(env.DEMO, false) || process.argv.includes('--demo'),
  sessionSecret: env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  // 32-byte key (hex or base64) for encrypting contact PII at rest.
  dataKey: env.DATA_ENCRYPTION_KEY || '',
  adminEmail: env.ADMIN_EMAIL || 'admin@skipalphabuzi.local',
  adminPassword: env.ADMIN_PASSWORD || '',
  publicBaseUrl: (env.PUBLIC_BASE_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
  anthropicKey: env.ANTHROPIC_API_KEY || '',
  anthropicModel: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
  googlePlacesKey: env.GOOGLE_PLACES_API_KEY || '',
  osmEnabled: bool(env.OSM_ENABLED, true),
  overpassUrl: env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter',
  resendKey: env.RESEND_API_KEY || '',
  resendWebhookSecret: env.RESEND_WEBHOOK_SECRET || '',
  // MX lookups for email verification (set 0 where DNS is unavailable)
  emailVerify: bool(env.EMAIL_VERIFY, true),
  ingestApiKey: env.INGEST_API_KEY || '',
  tz: env.TZ || 'America/New_York',
  schedulerEnabled: bool(env.SCHEDULER, true),
  // Off by default in demo mode: a public demo should not fetch arbitrary websites.
  websiteAudit: bool(env.WEBSITE_AUDIT, !(bool(env.DEMO, false) || process.argv.includes('--demo')))
};

export const aiAvailable = () => Boolean(config.anthropicKey);
