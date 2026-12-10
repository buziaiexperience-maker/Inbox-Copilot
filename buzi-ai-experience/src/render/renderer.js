import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg, probe, run } from '../media/exec.js';
import { ttsProvider, linePath } from '../media/tts.js';
import { sfxFile, musicLoop } from '../media/sound.js';
import { renderSceneLayers, renderCover } from './layers.js';
import { buildCues, toAss, toSrt, toVtt, checkCues } from './captions.js';
import { PROFILES, checkAgainstProfile } from './profiles.js';

export const TIMING = { lead: 0.3, gap: 0.22, tail: 0.5, minScene: 2.2 };

/** Scene and line timings from measured audio durations. */
export function computeTimeline(scenes) {
  let t = 0;
  const out = [];
  for (const sc of scenes) {
    const start = t;
    let cursor = start + TIMING.lead;
    const lines = sc.lines.map((l) => {
      const line = { ...l, start: cursor, end: cursor + l.duration };
      cursor = line.end + TIMING.gap;
      return line;
    });
    const end = Math.max(start + TIMING.minScene, (lines.at(-1)?.end ?? start) + TIMING.tail);
    out.push({ ...sc, start, duration: end - start, lines });
    t = end;
  }
  return { scenes: out, total: t };
}

/**
 * Voiceover Agent + Media Generation Agent: speech per line, graphics layers per scene,
 * sound effects and music. Every file is registered with its license and checksum.
 */
export async function prepareAssets({ cfg, brand, assets }, { episode, script, board }) {
  const dir = assets.dirFor(cfg.mediaDir, episode.id);
  const tts = ttsProvider(cfg, brand);
  const scenes = [];
  for (const [si, sc] of script.scenes.entries()) {
    const lines = [];
    for (const [li, l] of sc.lines.entries()) {
      const r = await tts.synth({ text: l.text, speaker: l.speaker, delivery: l.delivery, out: linePath(dir, si, li) });
      await assets.register({ id: `${episode.id}-vo-${si}-${li}`, kind: 'voiceover', file: r.file, provider: tts.name, prompt: l.text, license: tts.license, episodeId: episode.id });
      lines.push({ speaker: l.speaker, text: l.text, file: r.file, duration: r.duration });
    }
    scenes.push({ index: si, purpose: sc.purpose, lines });
  }
  const timeline = computeTimeline(scenes);

  const label = episode.series_name && episode.episode_number ? `EP ${episode.episode_number}` : '';
  for (const sc of timeline.scenes) {
    const b = board.scenes[sc.index];
    sc.layers = await renderSceneLayers(cfg, brand, b, dir, { palette: board.palette_variant, episodeLabel: label });
    for (const l of sc.layers) {
      await assets.register({ id: `${episode.id}-layer-${sc.index}-${l.id}`, kind: 'graphic', file: l.file, provider: 'brand-template', prompt: `${b.layout}:${l.id}`, license: 'original', episodeId: episode.id });
    }
    const sfxName = b.sfx !== 'none' ? b.sfx : (script.scenes[sc.index].sfx || []).find((x) => x !== 'none');
    sc.sfx = sfxName ? await sfxFile(dir, sfxName) : null;
    if (sc.sfx) await assets.register({ id: `sfx-${sfxName}`, kind: 'sfx', file: sc.sfx, provider: 'procedural-ffmpeg', prompt: sfxName, license: 'original', episodeId: episode.id });
    sc.layout = b.layout; sc.camera = b.camera; sc.transition = b.transition;
  }
  const music = await musicLoop(dir, board.music_mood);
  await assets.register({ id: `music-${board.music_mood}`, kind: 'music', file: music, provider: 'procedural-ffmpeg', prompt: board.music_mood, license: 'original', episodeId: episode.id });
  return { dir, music, ...timeline, ttsProvider: tts.name };
}

const q = (s) => `'${s}'`;

function cameraFilter(camera, D) {
  switch (camera) {
    case 'slow_zoom_in': return `scale=w=${q(`trunc(1080*(1+0.07*t/${D})/2)*2`)}:h=-2:eval=frame,crop=1080:1920`;
    case 'slow_zoom_out': return `scale=w=${q(`trunc(1080*(1.07-0.07*t/${D})/2)*2`)}:h=-2:eval=frame,crop=1080:1920`;
    case 'pan_left': return `scale=1166:-2,crop=1080:1920:x=${q(`(iw-1080)*(1-t/${D})`)}:y=${q('(ih-1920)/2')}`;
    case 'pan_right': return `scale=1166:-2,crop=1080:1920:x=${q(`(iw-1080)*t/${D}`)}:y=${q('(ih-1920)/2')}`;
    default: return 'null';
  }
}

/** When each layer appears: in step with the lines where possible. */
export function layerStarts(sc) {
  const elems = sc.layers.filter((l) => l.role === 'element');
  const lineStarts = sc.lines.map((l) => Math.max(0.35, l.start - sc.start));
  const n = elems.length;
  return sc.layers.map((l) => {
    if (l.role === 'background') return 0;
    if (l.role === 'headline') return 0.1;
    if (l.role === 'character') return 0.15;
    const i = elems.indexOf(l);
    if (sc.layout === 'kinetic_text') return 0.25 + i * 0.22;
    if (lineStarts.length >= n && n > 1) return lineStarts[i];
    const span = Math.max(0.6, sc.duration * 0.55);
    return 0.4 + (n > 1 ? (i * span) / n : 0);
  });
}

async function renderScene(sc, out, cfg) {
  const D = sc.duration.toFixed(3);
  const args = [];
  sc.layers.forEach((l) => args.push('-loop', '1', '-framerate', String(cfg.render.fps), '-t', D, '-i', l.file));
  const starts = layerStarts(sc);
  const f = [`[0:v]format=rgba,${cameraFilter(sc.camera, D)},format=rgba[b0]`];
  let prev = 'b0';
  sc.layers.slice(1).forEach((l, k) => {
    const i = k + 1, S = starts[i].toFixed(2);
    const p = `max(0,1-(t-${S})/0.35)`;
    let x = '0', y = '0';
    if (l.role === 'headline') y = `-70*${p}`;
    else if (l.role === 'character') y = `10*sin(2*PI*0.8*t)+120*${p}`;
    else if (sc.transition === 'slide_left' || sc.layout === 'chat') x = `140*${p}`;
    else y = `110*${p}`;
    f.push(`[${i}:v]format=rgba,fade=t=in:st=${S}:d=0.35:alpha=1[l${i}]`);
    f.push(`[${prev}][l${i}]overlay=x=${q(x)}:y=${q(y)}:eval=frame[o${i}]`);
    prev = `o${i}`;
  });
  let tail = 'format=yuv420p';
  if (sc.transition === 'fade') tail = 'fade=t=in:st=0:d=0.3,' + tail;
  if (sc.transition === 'glitch') tail = `rgbashift=rh=14:bh=-14:enable=${q('lt(t,0.3)')},` + tail;
  if (sc.transition === 'zoom') tail = `scale=w=${q('trunc(1080*(1+0.12*max(0,1-t/0.3))/2)*2')}:h=-2:eval=frame,crop=1080:1920,` + tail;
  f.push(`[${prev}]${tail}[v]`);
  await ffmpeg([...args, '-filter_complex', f.join(';'), '-map', '[v]', '-t', D, '-r', String(cfg.render.fps),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', out]);
}

async function mixAudio(prep, out) {
  const T = prep.total.toFixed(3);
  const args = [];
  const voice = [], fx = [];
  let idx = 0;
  for (const sc of prep.scenes) {
    for (const l of sc.lines) { args.push('-i', l.file); voice.push({ idx: idx++, at: l.start }); }
    if (sc.sfx) { args.push('-i', sc.sfx); fx.push({ idx: idx++, at: sc.start + 0.05 }); }
  }
  args.push('-stream_loop', '-1', '-i', prep.music);
  const musicIdx = idx;
  const f = [];
  const delayed = (list, tag) => list.map(({ idx: i, at }, k) => { f.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(at * 1000)}:all=1[${tag}${k}]`); return `[${tag}${k}]`; });
  const v = delayed(voice, 'v');
  f.push(`${v.join('')}amix=inputs=${v.length}:normalize=0:duration=longest,apad,atrim=0:${T},asplit=2[voice][sc]`);
  if (fx.length) {
    const x = delayed(fx, 'x');
    f.push(`${x.join('')}amix=inputs=${x.length}:normalize=0:duration=longest,volume=0.45,apad,atrim=0:${T}[fx]`);
  } else f.push(`anullsrc=r=48000:cl=stereo,atrim=0:${T}[fx]`);
  f.push(`[${musicIdx}:a]aresample=48000,atrim=0:${T},volume=0.20,afade=t=in:d=0.6,afade=t=out:st=${Math.max(0, prep.total - 1.2).toFixed(2)}:d=1.2[mus]`);
  f.push('[mus][sc]sidechaincompress=threshold=0.015:ratio=10:attack=15:release=350[duck]');
  f.push('[voice][fx][duck]amix=inputs=3:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]');
  await ffmpeg([...args, '-filter_complex', f.join(';'), '-map', '[a]', '-t', T, '-ar', '48000', '-ac', '2', out]);
}

export async function measureLoudness(file) {
  const { err } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const summary = err.slice(err.lastIndexOf('Summary:'));
  const I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1]);
  return { integratedLufs: I, truePeakDbfs: peak };
}

/** Video Rendering Agent: scenes -> master with burned captions, clean version, platform copies, captions, covers. */
/** Crops the host clip to a square around the face and makes the circular mask and gold ring. */
async function prepareHost(brand, dir, seconds) {
  const h = brand.host || {};
  if (!h.enabled || !h.video || !fs.existsSync(h.video)) return null;
  const S = h.size, R = 2 * S; // draw mask and ring at 2x, then scale down for smooth edges
  const video = path.join(dir, 'host.mp4'), mask = path.join(dir, 'host_mask.png'), ring = path.join(dir, 'host_ring.png');
  await ffmpeg(['-i', h.video, '-an', '-t', String(Math.min(seconds, 60)), '-vf',
    `crop='min(iw,ih)':'min(iw,ih)':'(iw-min(iw,ih))/2':'(ih-min(iw,ih))/3',scale=${S}:${S},fps=30,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', video]);
  await ffmpeg(['-f', 'lavfi', '-i', `color=black:s=${R}x${R},format=gray,geq=lum='255*lte(hypot(X-${S},Y-${S}),${S - 2})'`, '-vf', `scale=${S}:${S}`, '-frames:v', '1', mask]);
  const RR = R + 32, c = RR / 2;
  const [r, g, b] = [0xF5, 0xC5, 0x42];
  await ffmpeg(['-f', 'lavfi', '-i', `color=black@0:s=${RR}x${RR},format=rgba,geq=r=${r}:g=${g}:b=${b}:a='255*between(hypot(X-${c},Y-${c}),${S - 4},${c - 1})'`,
    '-vf', `scale=${S + 16}:${S + 16}`, '-frames:v', '1', mask.replace('mask', 'ring_tmp')]);
  fs.renameSync(mask.replace('mask', 'ring_tmp'), ring);
  return { video, mask, ring, x: h.left, y: 1920 - brand.captions.safeBottomPx - S };
}

export async function renderVideo({ cfg, brand, assets }, { episode, prep, promotion }) {
  const dir = prep.dir;
  const outFiles = {};
  const clipList = [];
  for (const sc of prep.scenes) {
    const clip = path.join(dir, `scene_${String(sc.index).padStart(2, '0')}.mp4`);
    await renderScene(sc, clip, cfg);
    clipList.push(`file '${clip.replace(/'/g, "'\\''")}'`);
  }
  const listFile = path.join(dir, 'scenes.txt');
  fs.writeFileSync(listFile, clipList.join('\n'));
  const silent = path.join(dir, 'video_silent.mp4');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', silent]);
  const mix = path.join(dir, 'mix.wav');
  await mixAudio(prep, mix);

  const lines = prep.scenes.flatMap((s) => s.lines);
  const cues = buildCues(lines, { maxWords: brand.captions.maxWordsPerCue });
  fs.writeFileSync(path.join(dir, 'captions.srt'), toSrt(cues));
  fs.writeFileSync(path.join(dir, 'captions.vtt'), toVtt(cues));
  const assFile = path.join(dir, 'captions.ass');
  const T = prep.total.toFixed(3);
  // Optional circular host window (Buzi or his licensed AI clone), bottom-left, above the platform UI.
  const host = await prepareHost(brand, dir, Number(T));
  if (host) await assets.register({ id: `${episode.id}-host`, kind: 'host_video', file: brand.host.video, source: 'owner', provider: 'owner', license: 'owner-likeness', episodeId: episode.id });
  const capBrand = host ? { ...brand, host: { ...brand.host, active: true } } : brand;
  fs.writeFileSync(assFile, toAss(cues, capBrand));
  outFiles.srt = path.join(dir, 'captions.srt');
  outFiles.vtt = path.join(dir, 'captions.vtt');

  const encode = (withCaptions, out) => {
    const bar = `color=c=${brand.colors.accent}:s=1080x10:r=${cfg.render.fps}`;
    const assPath = assFile.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    const capf = withCaptions ? `,ass=${q(assPath)}` : '';
    let vf = `[0:v][2:v]overlay=x=${q(`-w+w*t/${T}`)}:y=0:shortest=1`;
    const extra = [];
    if (host) {
      extra.push('-stream_loop', '-1', '-i', host.video, '-loop', '1', '-i', host.mask, '-loop', '1', '-i', host.ring);
      vf += `[b];[3:v]format=rgba[hv];[4:v]format=gray[mk];[hv][mk]alphamerge[hc];[b][5:v]overlay=x=${host.x - 8}:y=${host.y - 8}:shortest=1[r];[r][hc]overlay=x=${host.x}:y=${host.y}:shortest=1`;
    }
    vf += `${capf},format=yuv420p[v]`;
    return ffmpeg(['-i', silent, '-i', mix, '-f', 'lavfi', '-i', bar, ...extra, '-filter_complex', vf, '-map', '[v]', '-map', '1:a',
      '-t', T, '-r', String(cfg.render.fps), '-c:v', 'libx264', '-preset', cfg.render.preset, '-crf', String(cfg.render.crf),
      '-profile:v', 'high', '-level', '4.2', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart',
      '-metadata', `title=${episode.topic}`, '-metadata', `comment=${episode.id}`, out]);
  };
  outFiles.master = path.join(dir, 'master.mp4');
  outFiles.clean = path.join(dir, 'clean.mp4');
  await encode(true, outFiles.master);
  await encode(false, outFiles.clean);
  outFiles.youtube_short = path.join(dir, 'youtube_short.mp4');
  outFiles.instagram_reel = path.join(dir, 'instagram_reel.mp4');
  fs.copyFileSync(outFiles.master, outFiles.youtube_short);
  fs.copyFileSync(outFiles.master, outFiles.instagram_reel);

  const coverText = promotion?.instagram?.cover_text || episode.topic;
  outFiles.cover = await renderCover(cfg, brand, { title: coverText, episodeLabel: episode.id, file: path.join(dir, 'cover.jpg'), width: 1080, height: 1920 });
  outFiles.thumbnail = await renderCover(cfg, brand, { title: coverText, episodeLabel: episode.id, file: path.join(dir, 'thumbnail.jpg'), width: 1280, height: 720 });
  for (const [k, file] of Object.entries(outFiles)) {
    await assets.register({ id: `${episode.id}-out-${k}`, kind: `output_${k}`, file, provider: 'renderer', license: 'original', episodeId: episode.id });
  }

  const probes = {};
  for (const k of ['master', 'clean', 'youtube_short', 'instagram_reel']) probes[k] = await probe(outFiles[k]);
  const checks = {
    youtube_short: checkAgainstProfile(probes.youtube_short, PROFILES.youtube_short),
    instagram_reel: checkAgainstProfile(probes.instagram_reel, PROFILES.instagram_reel),
    clean: checkAgainstProfile(probes.clean, PROFILES.clean)
  };
  const loudness = await measureLoudness(outFiles.master);
  const captionProblems = checkCues(cues, prep.total);
  return {
    files: Object.fromEntries(Object.entries(outFiles).map(([k, v]) => [k, path.relative(cfg.mediaDir, v)])),
    durationSec: Number(probes.master.format.duration),
    sizeBytes: Number(probes.master.format.size),
    video: (({ codec_name, width, height, r_frame_rate, pix_fmt, profile }) => ({ codec_name, width, height, r_frame_rate, pix_fmt, profile }))(probes.master.streams.find((s) => s.codec_type === 'video')),
    audio: (({ codec_name, sample_rate, channels }) => ({ codec_name, sample_rate, channels }))(probes.master.streams.find((s) => s.codec_type === 'audio')),
    profileChecks: checks,
    loudness,
    captions: { cues: cues.length, problems: captionProblems, timingSource: `measured ${prep.ttsProvider} audio per line; words spaced by length within each line` },
    scenes: prep.scenes.map((s) => ({ index: s.index, start: +s.start.toFixed(2), duration: +s.duration.toFixed(2), layout: s.layout, layers: s.layers.length }))
  };
}
