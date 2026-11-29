// One-off scan for external schedulers (Render cron job, GitHub Actions, system cron).
import './env.js';
import { runScan } from './scan.js';

const result = await runScan();
console.log(JSON.stringify(result, null, 2));
process.exit(result.errors?.length ? 1 : 0);
