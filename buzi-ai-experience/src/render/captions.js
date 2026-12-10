// Caption cues built from the measured narration audio. Line start and end times are the real
// audio times; words inside a line are spaced in proportion to their length.

export function wordTimings(text, start, end) {
  const words = text.split(/\s+/).filter(Boolean);
  const weight = (w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length + 1);
  const total = words.reduce((a, w) => a + weight(w), 0) || 1;
  let t = start;
  return words.map((w) => {
    const d = ((end - start) * weight(w)) / total;
    const out = { word: w, start: t, end: t + d };
    t += d;
    return out;
  });
}

/** Split each spoken line into short cues (at most maxWords) and keep word timings for highlighting. */
export function buildCues(timeline, { maxWords = 4 } = {}) {
  const cues = [];
  for (const line of timeline) {
    const words = wordTimings(line.text, line.start, line.end);
    for (let i = 0; i < words.length; i += maxWords) {
      const chunk = words.slice(i, i + maxWords);
      cues.push({ start: chunk[0].start, end: chunk.at(-1).end, speaker: line.speaker, words: chunk, text: chunk.map((w) => w.word).join(' ') });
    }
  }
  return cues;
}

const pad = (n, w = 2) => String(Math.floor(n)).padStart(w, '0');
const stamp = (sec, sep) => `${pad(sec / 3600)}:${pad((sec / 60) % 60)}:${pad(sec % 60)}${sep}${pad(Math.round((sec % 1) * 1000) % 1000, 3)}`;

export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');
export const toVtt = (cues) => `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`;

const assTime = (s) => `${Math.floor(s / 3600)}:${pad((s / 60) % 60)}:${pad(s % 60)}.${pad(Math.round((s % 1) * 100) % 100)}`;
const assColor = (hex) => { const h = hex.replace('#', ''); return `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase(); };
const assEsc = (s) => s.replace(/[{}\\]/g, '');

/** ASS subtitles: one event per word, the current word in the highlight color (word-by-word highlighting). */
export function toAss(cues, brand, { width = 1080, height = 1920 } = {}) {
  const cap = brand.captions;
  const speakerColor = { teacher: brand.colors.teacher, student: brand.colors.student, narrator: brand.colors.text };
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,${brand.font},${cap.fontSize},${assColor(brand.colors.text)},${assColor(brand.colors.text)},&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,7,3,2,${brand.host?.active ? brand.host.left + brand.host.size + 30 : brand.safeArea.sides},${brand.safeArea.sides},${cap.safeBottomPx},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const events = [];
  for (const c of cues) {
    c.words.forEach((w, i) => {
      const end = i === c.words.length - 1 ? c.end : c.words[i + 1].start;
      const text = c.words.map((x, j) => (j === i
        ? `{\\c${assColor(cap.highlightColor)}\\fscx108\\fscy108}${assEsc(x.word.toUpperCase())}{\\r}`
        : `{\\c${assColor(j < i ? speakerColor[c.speaker] || brand.colors.text : brand.colors.text)}}${assEsc(x.word.toUpperCase())}{\\r}`)).join(' ');
      events.push(`Dialogue: 0,${assTime(w.start)},${assTime(end)},Cap,,0,0,0,,${text}`);
    });
  }
  return head + events.join('\n') + '\n';
}

/** Checks that cues are ordered, non-overlapping, inside the audio and readable. */
export function checkCues(cues, totalDuration, { maxCps = 20 } = {}) {
  const problems = [];
  cues.forEach((c, i) => {
    if (c.end <= c.start) problems.push(`cue ${i + 1} has no duration`);
    if (i && c.start < cues[i - 1].end - 0.01) problems.push(`cue ${i + 1} overlaps the previous cue`);
    if (c.end > totalDuration + 0.05) problems.push(`cue ${i + 1} ends after the audio`);
    const cps = c.text.length / Math.max(0.01, c.end - c.start);
    if (cps > maxCps) problems.push(`cue ${i + 1} reads at ${cps.toFixed(0)} chars/sec (max ${maxCps})`);
  });
  return problems;
}
