import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRequest, normalize, mockScript, SCRIPT_SCHEMA, userPrompt } from '../src/studio.js';
import { toVoiceover, toSrt } from '../public/studio/exports.js';

test('parseRequest requires a topic and falls back to safe defaults', () => {
  assert.throws(() => parseRequest({ topic: '   ' }), /topic/);
  const r = parseRequest({ topic: '  Black   holes ', length: 'huge', audience: 'x', humor: 'silly' });
  assert.equal(r.topic, 'Black holes');
  assert.equal(r.length, 'standard');
  assert.equal(r.audience, 'beginners');
  assert.equal(r.teacher, 'Professor Circuit');
  assert.ok(parseRequest({ topic: 'a'.repeat(999) }).topic.length <= 200);
});

test('every object in the schema is strict, as structured outputs require', () => {
  const walk = (s) => {
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual(s.required.sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.type === 'array') walk(s.items);
  };
  walk(SCRIPT_SCHEMA);
});

test('normalize fills gaps and recomputes runtime from scenes', () => {
  const s = normalize({ scenes: [{ duration_seconds: 10.4, lines: [{ speaker: 'A', line: 'hi' }, { line: '' }] }, { duration_seconds: 20 }], runtime_seconds: 999 }, { topic: 'T' });
  assert.equal(s.runtime_seconds, 30);
  assert.equal(s.scenes[0].heading, 'Scene 1');
  assert.equal(s.scenes[0].lines.length, 1);
  assert.deepEqual(s.youtube.tags, []);
  assert.deepEqual(s.shorts_cut.lines, []);
});

test('mock script uses the chosen character names and topic', () => {
  const s = mockScript(parseRequest({ topic: 'Wi-Fi', teacher: 'Dr Bolt', student: 'Pixel' }));
  assert.ok(s.scenes.length >= 3);
  const speakers = new Set(s.scenes.flatMap((sc) => sc.lines.map((l) => l.speaker)));
  assert.deepEqual([...speakers].sort(), ['Dr Bolt', 'Pixel']);
  assert.match(s.title_options[0], /Wi-Fi/);
  assert.match(userPrompt(parseRequest({ topic: 'Wi-Fi', length: 'short' })), /about 60 seconds/);
});

test('exports produce a voiceover script and valid, increasing SRT timings', () => {
  const s = mockScript(parseRequest({ topic: 'Wi-Fi' }));
  const txt = toVoiceover(s);
  assert.match(txt, /\[SCENE 1: The hook/);
  assert.match(txt, /PROFESSOR CIRCUIT \(grand, proud\): /);
  const srt = toSrt(s);
  const times = [...srt.matchAll(/(\d\d):(\d\d):(\d\d),(\d{3}) --> (\d\d):(\d\d):(\d\d),(\d{3})/g)]
    .map((m) => [m.slice(1, 5), m.slice(5, 9)].map(([h, mi, se, ms]) => +h * 3600 + +mi * 60 + +se + +ms / 1000));
  assert.equal(times.length, s.scenes.reduce((n, sc) => n + sc.lines.length, 0));
  times.forEach(([a, b], i) => { assert.ok(b > a); if (i) assert.ok(a >= times[i - 1][1] - 0.002); });
  assert.ok(Math.abs(times.at(-1)[1] - s.runtime_seconds) < 0.01);
});
