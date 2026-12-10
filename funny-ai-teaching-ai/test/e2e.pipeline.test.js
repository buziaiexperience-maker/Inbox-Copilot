import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { testFactory } from './helpers.js';
import { mockAdapters } from '../src/publish/mock.js';
import { closeBrowser } from '../src/render/layers.js';
import { probe } from '../src/media/exec.js';
import { addDays, zonedDate } from '../src/lib/time.js';

after(closeBrowser);

test('one episode goes from IDEA to VERIFIED: real render, all gates, approval, publish to fake platforms', { timeout: 600_000 }, async () => {
  const { adapters, store } = mockAdapters();
  const f = testFactory({ adapters });
  try {
    const o = f.orchestrator;
    const date = addDays(zonedDate(new Date(), f.cfg.timezone), 1);
    const ep0 = o.createEpisode({ plan: { series_name: 'AI 101', category: 'ai_fundamentals', audience: 'beginners', learning_objective: 'Know what a context window is.', humor_mechanism: 'workplace_humor', next_episode_teaser: 'Next: tokens.' }, topic: 'What a context window is', date });
    const seen = [ep0.state];
    for (let i = 0; i < 9; i++) {
      const r = await o.runStage(ep0.id);
      seen.push(r.state);
      if (r.state === 'QA_PASSED') break;
    }
    assert.deepEqual(seen, ['IDEA', 'RESEARCHED', 'SCRIPTED', 'FACT_CHECKED', 'STORYBOARDED', 'ASSETS_READY', 'RENDERED', 'QA_PASSED']);

    const qa = o.artifact(ep0.id, 'qa');
    assert.equal(qa.passed, true, JSON.stringify(qa.gates.filter((g) => !g.ok)));
    assert.equal(qa.contentMode, 'demo');

    // Semi-autonomous (default): it waits for a human.
    assert.equal((await o.runStage(ep0.id)).state, 'QA_PASSED');
    o.approve(ep0.id, 'admin@test');

    // Real output files meet the master spec.
    const render = o.artifact(ep0.id, 'render');
    const master = await probe(path.join(f.cfg.mediaDir, render.files.master));
    const v = master.streams.find((s) => s.codec_type === 'video'), a = master.streams.find((s) => s.codec_type === 'audio');
    assert.equal(v.codec_name, 'h264'); assert.equal(v.width, 1080); assert.equal(v.height, 1920); assert.equal(v.r_frame_rate, '30/1');
    assert.equal(a.codec_name, 'aac'); assert.equal(a.sample_rate, '48000');
    for (const k of ['clean', 'youtube_short', 'instagram_reel', 'cover', 'thumbnail', 'srt', 'vtt']) assert.ok(fs.existsSync(path.join(f.cfg.mediaDir, render.files[k])), k);
    for (const k of ['script.json', 'script.md', 'manifest.json', 'production-report.md']) assert.ok(fs.existsSync(path.join(f.cfg.mediaDir, ep0.id, k)), k);
    const contract = JSON.parse(fs.readFileSync(path.join(f.cfg.mediaDir, ep0.id, 'script.json')));
    for (const key of ['video_id', 'working_title', 'content_category', 'series', 'target_audience', 'learning_objective', 'hook', 'full_narration', 'timeline', 'subtitle_instructions', 'background_music', 'estimated_duration_sec', 'call_to_action', 'source_references', 'youtube_metadata', 'instagram_metadata', 'risk_classification', 'estimated_production_cost_usd']) assert.ok(key in contract, key);

    // Every asset is in the registry with a license and checksum.
    const assets = f.assets.forEpisode(ep0.id);
    assert.ok(assets.length > 20);
    assert.ok(assets.every((x) => x.commercial_ok === 1 && /^[0-9a-f]{64}$/.test(x.sha256)));

    // Publish slot in the past so the fake platforms publish immediately.
    f.db.run('UPDATE episodes SET publish_date = ? WHERE id = ?', zonedDate(new Date(Date.now() - 86400_000), f.cfg.timezone), ep0.id);
    assert.equal((await o.runStage(ep0.id)).state, 'SCHEDULED');
    assert.equal(store.uploads, 1);
    let st;
    for (let i = 0; i < 4 && st !== 'PUBLISHED'; i++) st = (await o.runStage(ep0.id)).state;
    assert.equal(st, 'PUBLISHED');
    assert.equal((await o.runStage(ep0.id)).state, 'VERIFIED');
    const pubs = f.publisher.rows(ep0.id);
    assert.deepEqual(pubs.map((p) => p.status).sort(), ['verified', 'verified']);
    assert.equal(store.uploads, 1, 'uploaded exactly once');
    assert.equal(store.publishes, 1, 'published to Instagram exactly once');
  } finally {
    f.cleanup();
  }
});
