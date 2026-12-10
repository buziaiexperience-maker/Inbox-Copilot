import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.MOCK = '1';
const { createApp } = await import('../src/server.js');

async function withServer(fn) {
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  try { await fn(`http://127.0.0.1:${server.address().port}`); } finally { server.close(); }
}

test('config, page and demo generation work without an API key', () => withServer(async (base) => {
  const cfg = await fetch(`${base}/api/config`).then((r) => r.json());
  assert.equal(cfg.live, false);
  assert.match(await fetch(base).then((r) => r.text()), /Funny AI Teaching AI/);
  const res = await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: 'Photosynthesis' }) });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.mode, 'demo');
  assert.match(data.script.hook, /Photosynthesis/);
}));

test('missing topic is a 400 with a readable message', () => withServer(async (base) => {
  const res = await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /topic/);
}));
