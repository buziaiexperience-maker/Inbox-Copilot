// Output profiles. Platform limits change: re-check them against the official documentation
// before go-live (see docs/RUNBOOKS.md, "Platform requirement review").

export const MASTER = {
  width: 1080, height: 1920, fps: 30, vcodec: 'h264', pixFmt: 'yuv420p', acodec: 'aac', sampleRate: 48000,
  videoBitrateMaxKbps: 25000
};

export const PROFILES = {
  youtube_short: { ...MASTER, label: 'YouTube Shorts', maxDurationSec: 180, captions: 'burned' },
  instagram_reel: { ...MASTER, label: 'Instagram Reels', maxDurationSec: 90, captions: 'burned', maxFileMb: 300 },
  clean: { ...MASTER, label: 'Clean (no burned captions)', maxDurationSec: 600, captions: 'none' }
};

/** Validate a rendered file's ffprobe output against a profile. */
export function checkAgainstProfile(probe, profile) {
  const problems = [];
  const v = probe.streams.find((s) => s.codec_type === 'video');
  const a = probe.streams.find((s) => s.codec_type === 'audio');
  if (!v) return ['no video stream'];
  if (v.codec_name !== profile.vcodec) problems.push(`video codec ${v.codec_name}, expected ${profile.vcodec}`);
  if (v.width !== profile.width || v.height !== profile.height) problems.push(`resolution ${v.width}x${v.height}, expected ${profile.width}x${profile.height}`);
  if (v.pix_fmt !== profile.pixFmt) problems.push(`pixel format ${v.pix_fmt}, expected ${profile.pixFmt}`);
  const [n, d] = String(v.r_frame_rate).split('/').map(Number);
  if (Math.abs(n / (d || 1) - profile.fps) > 0.01) problems.push(`frame rate ${v.r_frame_rate}, expected ${profile.fps}`);
  if (v.field_order && !['progressive', 'unknown'].includes(v.field_order)) problems.push(`not progressive (${v.field_order})`);
  if (!a) problems.push('no audio stream');
  else {
    if (a.codec_name !== profile.acodec) problems.push(`audio codec ${a.codec_name}, expected ${profile.acodec}`);
    if (Number(a.sample_rate) !== profile.sampleRate) problems.push(`audio sample rate ${a.sample_rate}, expected ${profile.sampleRate}`);
  }
  const dur = Number(probe.format.duration);
  if (dur > profile.maxDurationSec) problems.push(`duration ${dur.toFixed(1)}s over the ${profile.maxDurationSec}s limit`);
  if (profile.maxFileMb && Number(probe.format.size) / 1e6 > profile.maxFileMb) problems.push('file too large');
  if (!/mp4/.test(probe.format.format_name)) problems.push(`container ${probe.format.format_name}, expected mp4`);
  return problems;
}
