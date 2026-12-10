import fs from 'node:fs';
import path from 'node:path';
import { sceneLayers, coverHtml } from './templates.js';

let browserPromise = null;

async function browser(cfg) {
  if (!browserPromise) {
    const { chromium } = await import('playwright-core');
    const executablePath = fs.existsSync(cfg.render.chromiumPath) ? cfg.render.chromiumPath : undefined;
    browserPromise = chromium.launch({ executablePath, args: ['--no-sandbox', '--font-render-hinting=none'] });
  }
  return browserPromise;
}

export async function closeBrowser() {
  if (browserPromise) { const b = await browserPromise; browserPromise = null; await b.close(); }
}

/** Draw every layer of a scene to its own transparent 1080x1920 PNG. */
export async function renderSceneLayers(cfg, brand, board, outDir, { palette, episodeLabel }) {
  const { css, layers } = sceneLayers(board, brand, { palette, episodeLabel });
  const b = await browser(cfg);
  const page = await b.newPage({ viewport: { width: cfg.render.width, height: cfg.render.height }, deviceScaleFactor: 1 });
  const files = [];
  try {
    for (const layer of layers) {
      await page.setContent(`<!DOCTYPE html><html><head><style>${css}</style></head><body>${layer.html}</body></html>`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const file = path.join(outDir, `layer_${String(board.scene_index).padStart(2, '0')}_${layer.id}.png`);
      await page.screenshot({ path: file, omitBackground: layer.role !== 'background' });
      files.push({ ...layer, file });
    }
  } finally {
    await page.close();
  }
  return files;
}

export async function renderCover(cfg, brand, { title, episodeLabel, file, width, height }) {
  const b = await browser(cfg);
  const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  try {
    await page.setContent(coverHtml({ title, brand, episodeLabel, width, height }), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: file, type: 'jpeg', quality: 92 });
  } finally {
    await page.close();
  }
  return file;
}
