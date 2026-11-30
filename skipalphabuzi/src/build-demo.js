// Build-time demo snapshot: run once (e.g. during `docker build`) with DATA_DIR pointing at a
// template folder. At startup, demo mode copies this snapshot instead of seeding, so the app
// starts instantly even on very small machines. Dates are shifted forward on copy.
import { config } from './config.js';
import { openDb, getDb, run } from './db.js';
import { ensureAdmin, ensureDefaults, seedDemo } from './seed.js';

if (!config.demo) { console.error('build-demo requires DEMO=1'); process.exit(1); }
openDb();
ensureAdmin();
ensureDefaults();
const t0 = Date.now();
await seedDemo();
run(`INSERT INTO settings(key, value) VALUES ('meta', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify({ seededAt: new Date().toISOString() }));
getDb().exec('PRAGMA wal_checkpoint(TRUNCATE)');
getDb().close();
console.log(`Demo snapshot written to ${config.dataDir} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
