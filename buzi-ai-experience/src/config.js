import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));

/**
 * All runtime configuration in one place. Secrets are read from the environment
 * (or from the encrypted credentials table) and are never written to logs.
 */
export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
  return {
    env: env.APP_ENV || 'development', // development | staging | production
    port: num(env.PORT, 4100),
    dataDir,
    dbPath: env.DB_PATH || path.join(dataDir, 'factory.db'),
    mediaDir: path.join(dataDir, 'media'),
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
    timezone: env.TIMEZONE || 'America/New_York',
    llm: {
      provider: env.ANTHROPIC_API_KEY && !bool(env.MOCK_LLM) ? 'anthropic' : 'mock',
      creativeModel: env.MODEL_CREATIVE || 'claude-opus-5-5',
      routineModel: env.MODEL_ROUTINE || 'claude-haiku-5-5',
      webSearchMaxUses: num(env.WEB_SEARCH_MAX_USES, 5)
    },
    tts: {
      provider: env.TTS_PROVIDER || 'espeak', // espeak | mock
      teacherVoice: env.TTS_TEACHER_VOICE || 'en-us+m3',
      studentVoice: env.TTS_STUDENT_VOICE || 'en-us+f4',
      narratorVoice: env.TTS_NARRATOR_VOICE || 'en-us+m1',
      wordsPerMinute: num(env.TTS_WPM, 165)
    },
    render: {
      chromiumPath: env.CHROMIUM_PATH || '/opt/pw-browsers/chromium',
      width: 1080,
      height: 1920,
      fps: 30,
      audioRate: 48000,
      crf: num(env.RENDER_CRF, 20),
      preset: env.RENDER_PRESET || 'medium'
    },
    budget: {
      dailyUsd: num(env.BUDGET_DAILY_USD, 5),
      monthlyUsd: num(env.BUDGET_MONTHLY_USD, 100),
      perVideoUsd: num(env.BUDGET_PER_VIDEO_USD, 2)
    },
    quality: {
      maxRegenerations: num(env.QA_MAX_REGENERATIONS, 2),
      maxStageAttempts: num(env.MAX_STAGE_ATTEMPTS, 3),
      minDurationSec: num(env.MIN_DURATION_SEC, 20),
      maxDurationSec: num(env.MAX_DURATION_SEC, 90)
    },
    youtube: {
      enabled: bool(env.YOUTUBE_ENABLED),
      clientId: env.YOUTUBE_CLIENT_ID || '',
      clientSecret: env.YOUTUBE_CLIENT_SECRET || '',
      channelId: env.YOUTUBE_CHANNEL_ID || '',
      playlistId: env.YOUTUBE_PLAYLIST_ID || '',
      defaultPrivacy: env.YOUTUBE_DEFAULT_PRIVACY || 'private',
      categoryId: env.YOUTUBE_CATEGORY_ID || '27', // Education
      apiBase: env.YOUTUBE_API_BASE || 'https://www.googleapis.com',
      oauthBase: env.GOOGLE_OAUTH_BASE || 'https://oauth2.googleapis.com'
    },
    instagram: {
      enabled: bool(env.INSTAGRAM_ENABLED),
      userId: env.INSTAGRAM_USER_ID || '',
      graphBase: env.INSTAGRAM_GRAPH_BASE || 'https://graph.facebook.com',
      apiVersion: env.INSTAGRAM_API_VERSION || 'v21.0',
      shareToFeed: bool(env.INSTAGRAM_SHARE_TO_FEED, true)
    },
    auth: {
      adminEmail: env.ADMIN_EMAIL || '',
      adminPassword: env.ADMIN_PASSWORD || '',
      sessionSecret: env.SESSION_SECRET || '',
      sessionHours: num(env.SESSION_HOURS, 12)
    },
    encryptionKey: env.DATA_ENCRYPTION_KEY || '',
    scheduler: {
      enabled: bool(env.SCHEDULER_ENABLED, false),
      researchAt: env.SCHEDULE_RESEARCH || '06:00',
      produceAt: env.SCHEDULE_PRODUCE || '07:00',
      publishAt: env.SCHEDULE_PUBLISH || '12:00',
      analyticsEveryHours: num(env.SCHEDULE_ANALYTICS_HOURS, 6),
      weeklyReviewDay: num(env.SCHEDULE_WEEKLY_DAY, 1), // Monday
      bufferDays: num(env.BUFFER_DAYS, 7),
      calendarDays: num(env.CALENDAR_DAYS, 30)
    }
  };
}

export const config = loadConfig();
