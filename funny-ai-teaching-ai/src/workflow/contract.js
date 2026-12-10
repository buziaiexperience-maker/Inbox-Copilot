// Assembles the script output contract (section 7) as JSON and human-readable Markdown.

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function buildContract({ episode, script, factcheck, board, promo, render, prep, risk, costUsd, brand }) {
  const speakerName = (s) => brand.characters[s]?.name || s;
  const scenes = script.scenes.map((sc, i) => {
    const t = prep?.scenes?.[i];
    const b = board?.scenes?.[i] || {};
    return {
      index: i + 1, purpose: sc.purpose,
      start_sec: t ? +t.start.toFixed(2) : null, duration_sec: t ? +t.duration.toFixed(2) : null,
      narration: sc.lines.map((l) => ({ speaker: speakerName(l.speaker), text: l.text, delivery: l.delivery, emphasis: l.emphasis_words })),
      on_screen_text: sc.on_screen_text, visual: sc.visual_description, layout: b.layout, animation: sc.animation,
      camera: b.camera, asset_prompts: sc.asset_prompts, sfx: sc.sfx, transition: b.transition || sc.transition, alt_text: b.alt_text
    };
  });
  return {
    video_id: episode.id,
    working_title: script.working_title,
    content_category: episode.category,
    series: episode.series_name || null, episode_number: episode.episode_number || null,
    previous_episode_id: episode.previous_episode_id || null,
    target_audience: episode.audience,
    learning_objective: script.learning_objective,
    humor_mechanism: script.humor_mechanism,
    hook: script.hook,
    full_narration: script.scenes.flatMap((s) => s.lines.map((l) => `${speakerName(l.speaker)}: ${l.text}`)).join('\n'),
    timeline: scenes,
    subtitle_instructions: `${script.subtitle_notes} Word-by-word highlight, max ${brand.captions.maxWordsPerCue} words per cue, inside the bottom safe area.`,
    background_music: `${board?.music_mood || script.music_direction} (original procedural score, ducked under speech)`,
    estimated_duration_sec: render ? +render.durationSec.toFixed(1) : (prep ? +prep.total.toFixed(1) : null),
    call_to_action: script.call_to_action,
    next_episode_teaser: script.next_episode_teaser,
    source_references: [...new Set([...(script.sources || []).map((s) => s.url), ...factcheck.claims.flatMap((c) => c.source_urls)])].filter(Boolean),
    fact_check: factcheck.claims.map((c) => ({ claim: c.claim, verdict: c.verdict, sources: c.source_urls })),
    youtube_metadata: promo?.youtube || null,
    instagram_metadata: promo?.instagram || null,
    promotion: promo?.promo || null,
    risk_classification: risk,
    estimated_production_cost_usd: +costUsd.toFixed(4)
  };
}

export function contractMarkdown(c) {
  const lines = [
    `# ${c.working_title}`, '',
    `| Field | Value |`, `|---|---|`,
    `| Video ID | ${c.video_id} |`, `| Category | ${c.content_category} |`, `| Series | ${c.series || '-'} ${c.episode_number ? `#${c.episode_number}` : ''} |`,
    `| Audience | ${c.target_audience} |`, `| Learning objective | ${c.learning_objective} |`, `| Humor | ${c.humor_mechanism} |`,
    `| Duration | ${c.estimated_duration_sec ?? '-'} s |`, `| Risk | ${c.risk_classification} |`, `| Production cost | $${c.estimated_production_cost_usd} |`, '',
    `**Hook:** ${c.hook}`, '', '## Timeline', ''
  ];
  for (const s of c.timeline) {
    lines.push(`### ${s.index}. ${s.purpose}${s.start_sec !== null ? ` (${fmt(s.start_sec)}, ${s.duration_sec}s)` : ''}`);
    lines.push(`- **Layout:** ${s.layout || '-'} · **Camera:** ${s.camera || '-'} · **Transition:** ${s.transition}`);
    lines.push(`- **On screen:** ${s.on_screen_text}`, `- **Visual:** ${s.visual}`, `- **Animation:** ${s.animation}`);
    if (s.sfx?.length) lines.push(`- **SFX:** ${s.sfx.join(', ')}`);
    if (s.asset_prompts?.length) lines.push(`- **Asset prompts:** ${s.asset_prompts.join(' / ')}`);
    lines.push('');
    for (const n of s.narration) lines.push(`> **${n.speaker}** _(${n.delivery})_: ${n.text}`);
    lines.push('');
  }
  lines.push('## Subtitles', c.subtitle_instructions, '', '## Music', c.background_music, '', '## Call to action', c.call_to_action, c.next_episode_teaser ? `Next: ${c.next_episode_teaser}` : '', '');
  lines.push('## Fact check', ...c.fact_check.map((f) => `- **${f.verdict}**: ${f.claim}${f.sources.length ? ` (${f.sources.join(', ')})` : ''}`), '');
  lines.push('## Sources', ...(c.source_references.length ? c.source_references.map((u) => `- ${u}`) : ['- none recorded']), '');
  if (c.youtube_metadata) {
    lines.push('## YouTube', `**Title:** ${c.youtube_metadata.title}`, '', c.youtube_metadata.description, '', `**Tags:** ${c.youtube_metadata.tags.join(', ')}`, `**Hashtags:** ${c.youtube_metadata.hashtags.join(' ')}`, `**Pinned comment:** ${c.youtube_metadata.pinned_comment}`, '');
  }
  if (c.instagram_metadata) lines.push('## Instagram', c.instagram_metadata.caption, '', c.instagram_metadata.hashtags.join(' '), `**Cover text:** ${c.instagram_metadata.cover_text}`, '');
  return lines.join('\n');
}
