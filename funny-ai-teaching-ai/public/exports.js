// Export formats, shared by the browser page and the tests.

/** Plain voiceover script, one block per scene, for a TTS tool or teleprompter. */
export function toVoiceover(script) {
  const out = [`${script.title_options[0] || script.topic}`, ''];
  script.scenes.forEach((sc, i) => {
    out.push(`[SCENE ${i + 1}: ${sc.heading} (${sc.duration_seconds}s)]`);
    out.push(`VISUAL: ${sc.visual}`);
    if (sc.on_screen_text) out.push(`ON SCREEN: ${sc.on_screen_text}`);
    if (sc.sfx.length) out.push(`SFX: ${sc.sfx.join(', ')}`);
    for (const l of sc.lines) out.push(`${l.speaker.toUpperCase()}${l.delivery ? ` (${l.delivery})` : ''}: ${l.line}`);
    out.push('');
  });
  return out.join('\n');
}

/** SubRip captions, with each line's time shared out across its scene by word count. */
export function toSrt(script) {
  const ts = (sec) => {
    const ms = Math.round(sec * 1000);
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  const words = (s) => s.split(/\s+/).filter(Boolean).length || 1;
  let t = 0;
  let n = 0;
  const out = [];
  for (const sc of script.scenes) {
    const total = sc.lines.reduce((a, l) => a + words(l.line), 0) || 1;
    const dur = sc.duration_seconds || total / 2.5;
    for (const l of sc.lines) {
      const d = (dur * words(l.line)) / total;
      out.push(`${++n}\n${ts(t)} --> ${ts(t + d)}\n${l.speaker}: ${l.line}\n`);
      t += d;
    }
  }
  return out.join('\n');
}
