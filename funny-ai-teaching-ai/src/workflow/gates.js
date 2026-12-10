// Mandatory release gates. A video is publishable only when every gate passes.

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
export function similarity(a, b) {
  const A = new Set(norm(a)), B = new Set(norm(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export const LIMITS = {
  youtubeTitle: 100, youtubeDescription: 5000, youtubeTagsChars: 500,
  instagramCaption: 2200, instagramHashtags: 30, loudnessMin: -16, loudnessMax: -12, truePeakMax: -1.0
};

/** Returns [{ gate, ok, detail }]. */
export function technicalGates({ cfg, render, script, board, promo, factcheck, assetProblems, others = [] }) {
  const g = [];
  const add = (gate, ok, detail = '') => g.push({ gate, ok: Boolean(ok), detail });
  const pc = render.profileChecks;
  add('encoding_youtube', !pc.youtube_short.length, pc.youtube_short.join('; '));
  add('encoding_instagram', !pc.instagram_reel.length, pc.instagram_reel.join('; '));
  add('duration', render.durationSec >= cfg.quality.minDurationSec && render.durationSec <= cfg.quality.maxDurationSec,
    `${render.durationSec.toFixed(1)}s (allowed ${cfg.quality.minDurationSec}-${cfg.quality.maxDurationSec}s)`);
  const L = render.loudness;
  add('audio_loudness', L.integratedLufs >= LIMITS.loudnessMin && L.integratedLufs <= LIMITS.loudnessMax, `${L.integratedLufs} LUFS (target -14)`);
  add('audio_clipping', Number.isFinite(L.truePeakDbfs) && L.truePeakDbfs <= LIMITS.truePeakMax, `true peak ${L.truePeakDbfs} dBFS (max ${LIMITS.truePeakMax})`);
  add('subtitle_sync', !render.captions.problems.length && render.captions.cues > 0, render.captions.problems.join('; ') || `${render.captions.cues} cues from measured audio`);
  add('accessibility', board.scenes.every((s) => s.alt_text && s.alt_text.length > 3) && render.files.srt, 'captions file and alt text for every scene');
  add('fact_check', factcheck.overall === 'pass', factcheck.summary);
  add('copyright_eligibility', !assetProblems.length, assetProblems.join('; ') || 'all assets cleared for commercial use, checksums match');
  const hookScenes = script.scenes.filter((s) => s.purpose === 'hook');
  add('structure', hookScenes.length > 0 && script.scenes[0].purpose === 'hook' && script.scenes.some((s) => s.purpose === 'payoff') && script.scenes.some((s) => s.purpose === 'cta'), 'hook first, payoff and call to action present');
  add('teaches_a_concept', script.claims.some((c) => c.critical), 'at least one critical, verifiable claim');
  const yt = promo.youtube, ig = promo.instagram;
  const metaProblems = [];
  if (!yt.title || yt.title.length > LIMITS.youtubeTitle) metaProblems.push('YouTube title missing or over 100 characters');
  if (yt.description.length > LIMITS.youtubeDescription) metaProblems.push('YouTube description too long');
  if (yt.tags.join(',').length > LIMITS.youtubeTagsChars) metaProblems.push('YouTube tags over 500 characters');
  if (/[<>]/.test(yt.title + yt.description)) metaProblems.push('YouTube metadata contains < or >');
  if ((ig.caption + ' ' + ig.hashtags.join(' ')).length > LIMITS.instagramCaption) metaProblems.push('Instagram caption over 2200 characters');
  if (ig.hashtags.length > LIMITS.instagramHashtags) metaProblems.push('more than 30 Instagram hashtags');
  if (yt.title.trim().toLowerCase() === ig.caption.split('\n')[0].trim().toLowerCase()) metaProblems.push('identical copy across platforms');
  add('metadata', !metaProblems.length, metaProblems.join('; ') || 'within platform limits');
  const dup = others.map((o) => ({ id: o.id, s: Math.max(similarity(o.topic, script.working_title), similarity(o.hook || '', script.hook)) })).sort((a, b) => b.s - a.s)[0];
  add('duplicate_risk', !dup || dup.s < 0.6, dup ? `closest: ${dup.id} (${Math.round(dup.s * 100)}% similar)` : 'no earlier episodes');
  return g;
}

/** Risk classification for the script contract. */
export function riskClass({ factcheck, category, opportunity }) {
  const bad = factcheck.claims.filter((c) => c.verdict !== 'supported' && c.verdict !== 'opinion').length;
  const misinfo = opportunity?.scores?.misinformation_risk ?? 3;
  const copy = opportunity?.scores?.copyright_risk ?? 1;
  if (factcheck.overall !== 'pass' || misinfo >= 7 || copy >= 7) return 'high';
  if (bad || category === 'ai_news' || misinfo >= 4 || copy >= 4) return 'medium';
  return 'low';
}
