import fs from 'node:fs';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { costService } from './cost.js';
import { llmClient } from './agents/llm.js';
import { assetRegistry } from './media/assets.js';
import { credentialStore } from './lib/crypto.js';
import { brandFrom } from './brand.js';
import { youtubeAdapter } from './publish/youtube.js';
import { instagramAdapter } from './publish/instagram.js';
import { mockAdapters } from './publish/mock.js';
import { publishService } from './publish/index.js';
import { orchestrator } from './workflow/orchestrator.js';
import { analytics } from './analytics/collector.js';

/** Builds every service. Tests pass overrides (config, fake model client, fake platforms). */
export function createFactory({ cfg = loadConfig(), llm = null, adapters = null, fetchImpl = fetch } = {}) {
  fs.mkdirSync(cfg.mediaDir, { recursive: true });
  const db = openDb(cfg.dbPath);
  const costs = costService(db, cfg);
  const secret = cfg.encryptionKey || (cfg.env === 'production' ? null : 'development-only-key-do-not-use-in-production-0000');
  if (!secret) throw new Error('DATA_ENCRYPTION_KEY is required in production');
  const creds = credentialStore(db, secret);
  const usingMock = !adapters && process.env.PUBLISH_ADAPTERS === 'mock' && cfg.env !== 'production';
  const platform = adapters || (usingMock ? mockAdapters().adapters : {
    youtube: youtubeAdapter({ cfg, creds, fetchImpl }),
    instagram: instagramAdapter({ cfg, creds, fetchImpl })
  });
  const signing = cfg.auth.sessionSecret || secret;
  const f = {
    cfg, db, costs, creds,
    brand: () => brandFrom(db),
    assets: assetRegistry(db),
    adapters: platform,
    llm: llm || llmClient({ db, cfg, costs }),
    publisher: publishService({ db, cfg, adapters: platform, secret: signing }),
    mediaSecret: signing
  };
  f.orchestrator = orchestrator(f);
  f.analytics = analytics(f);
  return f;
}
