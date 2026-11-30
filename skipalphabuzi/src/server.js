import { config } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { ensureAdmin, ensureDefaults, seedDemo } from './seed.js';
import { startScheduler } from './scheduler.js';

openDb();
const created = ensureAdmin();
ensureDefaults();
if (config.demo) {
  console.log('DEMO mode: seeding synthetic, clearly labeled demo data (first run only)…');
  const t0 = Date.now();
  if (await seedDemo()) console.log(`Demo data ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
startScheduler();
const app = createApp();
app.listen(config.port, () => {
  console.log(`SkipAlphaBuzi on http://localhost:${config.port}${config.demo ? ' (DEMO — sign in as admin@skipalphabuzi.local / demo)' : ''}`);
  if (created) console.log(`Created admin user ${created}`);
});
