import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { createFactory } from '../src/factory.js';

process.env.LOG_SILENT = '1';

/** A factory on a temp directory with demo-mode AI, fast rendering and (optionally) fake platforms. */
export function testFactory({ env = {}, adapters = null, llm = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzi-'));
  const cfg = loadConfig({ DATA_DIR: dir, MOCK_LLM: '1', RENDER_PRESET: 'ultrafast', RENDER_CRF: '28', TTS_PROVIDER: 'espeak', ...env });
  const f = createFactory({ cfg, adapters, llm });
  f.cleanup = () => { f.db.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return f;
}
