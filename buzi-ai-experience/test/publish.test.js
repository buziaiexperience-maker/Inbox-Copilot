import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { credentialStore } from '../src/lib/crypto.js';
import { publishService, signedMediaUrl, verifyMediaSignature } from '../src/publish/index.js';
import { mockAdapters } from '../src/publish/mock.js';
import { youtubeAdapter } from '../src/publish/youtube.js';
import { instagramAdapter } from '../src/publish/instagram.js';

process.env.LOG_SILENT = '1';
const KEY = 'k'.repeat(40);
const ep = { id: 'BUZI-20261211-001', topic: 't' };
const files = { youtube_short: 'BUZI-20261211-001/youtube_short.mp4', instagram_reel: 'BUZI-20261211-001/instagram_reel.mp4', cover: 'BUZI-20261211-001/cover.jpg', thumbnail: 'BUZI-20261211-001/thumbnail.jpg' };
const meta = { youtube: { title: 'T', description: 'D', tags: ['a'], hashtags: ['#Shorts'] }, instagram: { caption: 'C', hashtags: ['#AI'] } };
const past = new Date(Date.now() - 60_000).toISOString();

function setup(adapters) {
  const db = openDb(':memory:');
  const cfg = loadConfig({ PUBLIC_BASE_URL: 'https://factory.example' });
  return { db, cfg, pub: publishService({ db, cfg, adapters, secret: 's3cret' }) };
}

test('publishing is idempotent: re-running never uploads or publishes twice', async () => {
  const { adapters, store } = mockAdapters();
  const { pub } = setup(adapters);
  await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  assert.equal(store.uploads, 1);
  for (let i = 0; i < 4; i++) await pub.publishDue({ episode: ep, files, meta });
  await pub.verify(ep); await pub.verify(ep);
  assert.equal(store.publishes, 1);
  assert.equal(pub.aggregate(ep.id), 'verified');
});

test('a crash after the upload but before saving the id does not create a duplicate (marker search)', async () => {
  const { adapters, store } = mockAdapters();
  const { pub, db } = setup(adapters);
  await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  db.run("UPDATE publications SET status = 'uploading', remote_id = NULL WHERE platform = 'youtube'"); // simulate lost id
  await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  assert.equal(store.uploads, 1);
  assert.equal(JSON.parse(pub.row(ep.id, 'youtube').detail).deduplicated, true);
});

test('if one platform fails, the other is not republished and retry touches only the failed one', async () => {
  const { adapters, store } = mockAdapters();
  adapters.instagram.createContainer = async () => { throw Object.assign(new Error('instagram: 400 bad video'), { retryable: false }); };
  const { pub } = setup(adapters);
  await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  await pub.publishDue({ episode: ep, files, meta });
  assert.equal(pub.row(ep.id, 'instagram').status, 'failed');
  assert.equal(pub.aggregate(ep.id), 'failed');
  await pub.publishDue({ episode: ep, files, meta });
  assert.equal(store.uploads, 1, 'YouTube untouched');
});

test('the kill switch blocks every publishing action', async () => {
  const { adapters, store } = mockAdapters();
  const { pub, db } = setup(adapters);
  db.setSetting('kill_switch', true);
  await assert.rejects(pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' }), /kill switch/);
  db.setSetting('kill_switch', false);
  await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  db.setSetting('kill_switch', true);
  await assert.rejects(pub.publishDue({ episode: ep, files, meta }), /kill switch/);
  assert.equal(store.publishes, 0);
});

test('demo content is never sent to a live platform; unconnected platforms get a ready-to-publish package', async () => {
  const { adapters } = mockAdapters();
  adapters.youtube.live = true; // pretend it is real
  adapters.instagram.configured = () => false;
  const { pub } = setup(adapters);
  const r = await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  assert.equal(r.youtube, 'blocked');
  assert.equal(r.instagram, 'package_ready');
});

test('transient upload errors are retried, not dead on the first try', async () => {
  const { adapters, store } = mockAdapters({ failUploads: 1 });
  const { pub } = setup(adapters);
  const r1 = await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  assert.equal(r1.youtube, 'retry');
  const r2 = await pub.schedule({ episode: ep, files, meta, publishAt: past, contentMode: 'demo' });
  assert.equal(r2.youtube, 'scheduled');
  assert.equal(store.uploads, 1);
});

test('signed media URLs: valid only for the exact file and before expiry', () => {
  const cfg = loadConfig({ PUBLIC_BASE_URL: 'https://f.example' });
  const u = new URL(signedMediaUrl(cfg, 's', 'BUZI-1', 'instagram_reel.mp4'));
  const exp = u.searchParams.get('exp'), sig = u.searchParams.get('sig');
  assert.ok(verifyMediaSignature('s', 'BUZI-1', 'instagram_reel.mp4', exp, sig));
  assert.ok(!verifyMediaSignature('s', 'BUZI-1', 'master.mp4', exp, sig));
  assert.ok(!verifyMediaSignature('s', 'BUZI-2', 'instagram_reel.mp4', exp, sig));
  assert.ok(!verifyMediaSignature('s', 'BUZI-1', 'instagram_reel.mp4', String(Math.floor(Date.now() / 1000) - 5), sig));
});

// ---------- contract tests against fake HTTP servers that follow the documented API shapes ----------
function fakeServer(handler) {
  return new Promise((resolve) => {
    const calls = [];
    const s = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => { calls.push({ method: req.method, url: req.url, headers: req.headers, body }); handler(req, res, body, calls); });
    }).listen(0, () => resolve({ base: `http://127.0.0.1:${s.address().port}`, calls, close: () => s.close() }));
  });
}
const send = (res, status, obj, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };

test('YouTube adapter: refreshes the token, refuses a different channel, uploads with publishAt, reads status', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-'));
  const video = path.join(tmp, 'v.mp4'); fs.writeFileSync(video, Buffer.alloc(2048, 1));
  let channelId = 'UC_RIGHT';
  const srv = await fakeServer((req, res, body) => {
    const base = `http://127.0.0.1:${req.socket.localPort}`;
    if (req.url === '/token') return send(res, 200, { access_token: 'AT1', expires_in: 3600 });
    if (req.headers.authorization !== 'Bearer AT1') return send(res, 401, { error: { message: 'bad token' } });
    if (req.url.startsWith('/youtube/v3/channels')) return send(res, 200, { items: [{ id: channelId, snippet: { title: 'Buzi AI Experience' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
    if (req.url.startsWith('/youtube/v3/playlistItems') && req.method === 'GET') return send(res, 200, { items: [] });
    if (req.url.startsWith('/upload/youtube/v3/videos')) return send(res, 200, {}, { location: `${base}/upload-session/1` });
    if (req.url === '/upload-session/1' && req.method === 'PUT') return send(res, 200, { id: 'VID123' });
    if (req.url.startsWith('/youtube/v3/videos?part=status')) return send(res, 200, { items: [{ status: { uploadStatus: 'processed', privacyStatus: 'private', publishAt: '2026-12-12T17:00:00Z' } }] });
    send(res, 404, { error: { message: 'not found' } });
  });
  const db = openDb(':memory:');
  const cfg = loadConfig({ YOUTUBE_ENABLED: '1', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'cs', YOUTUBE_CHANNEL_ID: 'UC_RIGHT', YOUTUBE_API_BASE: srv.base, GOOGLE_OAUTH_BASE: srv.base });
  const creds = credentialStore(db, KEY);
  const yt = youtubeAdapter({ cfg, creds });
  assert.equal(yt.configured(), false);
  creds.set('youtube_oauth', { refresh_token: 'RT' });
  assert.equal(yt.configured(), true);
  const r = await yt.upload({ file: video, title: 'Hello', description: 'Desc', tags: ['ai'], publishAt: '2026-12-12T17:00:00Z', marker: '[BUZI-1]' });
  assert.equal(r.remoteId, 'VID123');
  const init = srv.calls.find((c) => c.url.startsWith('/upload/youtube/v3/videos'));
  const sent = JSON.parse(init.body);
  assert.equal(sent.status.privacyStatus, 'private');
  assert.equal(sent.status.publishAt, '2026-12-12T17:00:00Z');
  assert.match(sent.snippet.description, /\[BUZI-1\]$/);
  assert.equal(init.headers['x-upload-content-length'], '2048');
  assert.equal(srv.calls.filter((c) => c.url === '/token').length, 1, 'token cached after refresh');
  assert.equal((await yt.status('VID123')).uploadStatus, 'processed');
  channelId = 'UC_SOMEONE_ELSE';
  await assert.rejects(yt.check(), /does not match/);
  srv.close();
});

test('YouTube adapter: quota and server errors are marked retryable/quota; revoked tokens say reconnect', async () => {
  let mode = 'quota';
  const srv = await fakeServer((req, res) => {
    if (req.url === '/token') return mode === 'revoked' ? send(res, 400, { error: 'invalid_grant' }) : send(res, 200, { access_token: 'AT', expires_in: 3600 });
    send(res, 403, { error: { message: 'quota', errors: [{ reason: 'quotaExceeded' }] } });
  });
  const db = openDb(':memory:');
  const cfg = loadConfig({ YOUTUBE_API_BASE: srv.base, GOOGLE_OAUTH_BASE: srv.base });
  const creds = credentialStore(db, KEY);
  creds.set('youtube_oauth', { refresh_token: 'RT' });
  const yt = youtubeAdapter({ cfg, creds });
  await assert.rejects(yt.check(), (e) => e.quota === true);
  mode = 'revoked';
  creds.set('youtube_oauth', { refresh_token: 'RT' });
  await assert.rejects(yt.check(), /reconnected/);
  srv.close();
});

test('Instagram adapter: account type check, container create, status poll and publish follow the Graph API', async () => {
  let polls = 0;
  const srv = await fakeServer((req, res, body) => {
    const u = new URL(req.url, 'http://x');
    const p = req.method === 'GET' ? u.searchParams : new URLSearchParams(body);
    if (p.get('access_token') !== 'IGTOKEN') return send(res, 400, { error: { code: 190, message: 'Invalid OAuth access token' } });
    if (u.pathname === '/v21.0/1784' && req.method === 'GET') return send(res, 200, { id: '1784', username: 'buziaiexperience', account_type: 'BUSINESS' });
    if (u.pathname === '/v21.0/1784/content_publishing_limit') return send(res, 200, { data: [{ quota_usage: 3, config: { quota_total: 50 } }] });
    if (u.pathname === '/v21.0/1784/media' && req.method === 'POST') {
      assert.equal(p.get('media_type'), 'REELS'); assert.match(p.get('video_url'), /^https:\/\//);
      return send(res, 200, { id: 'CONT1' });
    }
    if (u.pathname === '/v21.0/CONT1') return send(res, 200, { status_code: ++polls > 1 ? 'FINISHED' : 'IN_PROGRESS' });
    if (u.pathname === '/v21.0/1784/media_publish') { assert.equal(p.get('creation_id'), 'CONT1'); return send(res, 200, { id: 'MEDIA9' }); }
    send(res, 404, { error: { message: 'nope' } });
  });
  const db = openDb(':memory:');
  const cfg = loadConfig({ INSTAGRAM_ENABLED: '1', INSTAGRAM_USER_ID: '1784', INSTAGRAM_GRAPH_BASE: srv.base, PUBLIC_BASE_URL: 'https://factory.example' });
  const creds = credentialStore(db, KEY);
  const ig = instagramAdapter({ cfg, creds });
  assert.equal(ig.configured(), false);
  creds.set('instagram_token', { access_token: 'IGTOKEN' });
  assert.equal(ig.configured(), true);
  assert.equal((await ig.check()).account.account_type, 'BUSINESS');
  assert.equal(await ig.quotaLeft(), 47);
  const c = await ig.createContainer({ videoUrl: 'https://factory.example/public-media/x/instagram_reel.mp4?sig=1', caption: 'hi' });
  assert.equal((await ig.containerStatus(c)).code, 'IN_PROGRESS');
  assert.equal((await ig.containerStatus(c)).code, 'FINISHED');
  assert.equal(await ig.publish(c), 'MEDIA9');
  creds.set('instagram_token', { access_token: 'EXPIRED' });
  await assert.rejects(ig.check(), /190/);
  srv.close();
});

test('Instagram adapter: a personal account is refused (no workaround)', async () => {
  const srv = await fakeServer((req, res) => send(res, 200, { id: '1', account_type: 'PERSONAL' }));
  const db = openDb(':memory:');
  const creds = credentialStore(db, KEY);
  creds.set('instagram_token', { access_token: 'T' });
  const ig = instagramAdapter({ cfg: loadConfig({ INSTAGRAM_USER_ID: '1', INSTAGRAM_GRAPH_BASE: srv.base }), creds });
  await assert.rejects(ig.check(), /professional account/);
  srv.close();
});
