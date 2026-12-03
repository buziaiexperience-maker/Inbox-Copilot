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
  publicBaseUrl: (/^https?:\/\/[^\s]+$/i.test(String(env.PUBLIC_BASE_URL || '').trim()) ? env.PUBLIC_BASE_URL.trim() : `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
  anthropicKey: env.ANTHROPIC_API_KEY || '',
  anthropicModel: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
  googlePlacesKey: env.GOOGLE_PLACES_API_KEY || '',
  osmEnabled: bool(env.OSM_ENABLED, true),
  // Primary Overpass server; public mirrors are tried automatically if it fails (see providers/osm.js).
  overpassUrl: env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter',
  resendKey: env.RESEND_API_KEY || '',
  resendWebhookSecret: env.RESEND_WEBHOOK_SECRET || '',
  // MX lookups for email verification (set 0 where DNS is unavailable)
  emailVerify: bool(env.EMAIL_VERIFY, true),
  ingestApiKey: env.INGEST_API_KEY || '',
  tz: validTz(env.TZ),
  schedulerEnabled: bool(env.SCHEDULER, true),
  // Off by default in demo mode: a public demo should not fetch arbitrary websites.
  websiteAudit: bool(env.WEBSITE_AUDIT, !(bool(env.DEMO, false) || process.argv.includes('--demo')))
};

export const aiAvailable = () => Boolean(config.anthropicKey);

/** An invalid TZ must never crash startup (schedulers need a real IANA zone). */
function validTz(tz) {
  if (!tz) return 'America/New_York';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; }
  catch { console.warn(`TZ "${String(tz).slice(0, 60)}" is not a valid time zone (expected e.g. America/New_York) — using America/New_York.`); return 'America/New_York'; }
}
if (process.env.PUBLIC_BASE_URL && !/^https?:\/\//i.test(process.env.PUBLIC_BASE_URL.trim()))
  console.warn('PUBLIC_BASE_URL must start with https:// (e.g. https://your-service.onrender.com) — ignoring it.');
