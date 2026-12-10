// Browser audit against a LOCAL demo server (never production):
//   accessibility (axe-core), mobile horizontal overflow, page render time, stored XSS.
// Usage: AXE=/path/to/axe.min.js node qa-audit/scripts/browser-audit.cjs http://localhost:10020
const { chromium, devices } = require('playwright');
const fs = require('fs');
const URL = process.argv[2] || 'http://localhost:10020';
const AXE = fs.readFileSync(process.env.AXE, 'utf8');
const PAGES = ['today', 'speed', 'prospects', 'pipeline', 'revenue', 'map', 'outreach', 'health', 'targeting', 'agents', 'dashboard', 'setup', 'settings'];
const PAYLOAD = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';

(async () => {
  // 1. Plant a stored-XSS payload through the PUBLIC inbound form (as an anonymous visitor would).
  const inb = await fetch(`${URL}/api/public/inbound/consultation`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: PAYLOAD, email: 'xss@xss-probe.example', business: `XSS Probe ${PAYLOAD}`, zip: '27610', interest: PAYLOAD, message: PAYLOAD, consent: true }) });
  console.log('inbound payload accepted:', inb.status);

  const b = await chromium.launch();
  const results = { pages: {}, xss: {}, mobile: {} };
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  let dialogs = 0; p.on('dialog', (d) => { dialogs++; d.dismiss(); });
  await p.goto(URL); await p.waitForTimeout(800); await p.click('#lf button'); await p.waitForTimeout(1500);

  for (const name of PAGES) {
    const t0 = Date.now();
    await p.goto(`${URL}/#/${name}`); await p.waitForLoadState('networkidle'); await p.waitForTimeout(300);
    const ms = Date.now() - t0;
    await p.addScriptTag({ content: AXE });
    const ax = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })));
    results.pages[name] = { ms, violations: ax };
  }

  // 2. Stored XSS: search for the probe and open its drawer, plus Today / Speed-to-lead lists.
  await p.goto(`${URL}/#/prospects`); await p.waitForTimeout(1200);
  const q = await p.$('#pf input[name="q"]');
  if (q) { await q.fill('XSS Probe'); await p.click('#pf button.primary'); await p.waitForTimeout(1200); }
  const row = await p.$('tr.click'); if (row) { await row.click(); await p.waitForTimeout(1500); }
  results.xss.drawerOpened = Boolean(row);
  results.xss.drawerShowsEscapedText = row ? (await p.textContent('#drawer')).includes('<img src=x') : null;
  for (const name of ['today', 'speed', 'dashboard', 'outreach']) { await p.goto(`${URL}/#/${name}`); await p.waitForTimeout(1200); }
  results.xss.executed = await p.evaluate(() => window.__xss || 0);
  results.nativeDialogs = dialogs;
  results.pageErrors = errors;

  // 3. Mobile: horizontal page overflow at phone width.
  const m = await b.newContext({ ...devices['iPhone 13'] });
  const mp = await m.newPage();
  await mp.goto(URL); await mp.waitForTimeout(800); await mp.click('#lf button'); await mp.waitForTimeout(1500);
  for (const name of PAGES) {
    await mp.goto(`${URL}/#/${name}`); await mp.waitForTimeout(900);
    results.mobile[name] = await mp.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  }
  // PWA / installability signals
  results.pwa = await mp.evaluate(() => ({ manifest: Boolean(document.querySelector('link[rel="manifest"]')), serviceWorker: 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller) }));
  await b.close();
  console.log(JSON.stringify(results, null, 1));
})();
