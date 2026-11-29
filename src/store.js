// Tiny JSON-file store. Atomic writes, no native deps — fine for a single-user app.
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DATA_DIR, 'store.json');

const empty = () => ({ items: {}, processedIds: [], tokens: null, lastScan: null });

function load() {
  try {
    return { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch {
    return empty();
  }
}

let state = load();

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, FILE);
}

export const store = {
  getTokens: () => state.tokens,
  setTokens(tokens) { state.tokens = { ...(state.tokens || {}), ...tokens }; save(); },
  clearTokens() { state.tokens = null; save(); },

  isProcessed: (id) => state.processedIds.includes(id),
  markProcessed(id) {
    if (!state.processedIds.includes(id)) state.processedIds.push(id);
    if (state.processedIds.length > 5000) state.processedIds = state.processedIds.slice(-5000);
    save();
  },

  upsertItem(item) {
    state.items[item.id] = { ...(state.items[item.id] || {}), ...item, updatedAt: new Date().toISOString() };
    save();
    return state.items[item.id];
  },
  getItem: (id) => state.items[id],
  listItems(status) {
    return Object.values(state.items)
      .filter((i) => !status || i.status === status)
      .sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || ''));
  },

  setLastScan(info) { state.lastScan = info; save(); },
  getLastScan: () => state.lastScan,

  _reset() { state = empty(); save(); }
};
