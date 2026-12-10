import {
  TREND_SCHEMA, AUDIENCE_SCHEMA, PLAN_SCHEMA, COMEDY_SCHEMA, SCRIPT_SCHEMA, FACTCHECK_SCHEMA,
  STORYBOARD_SCHEMA, QA_SCHEMA, PROMOTION_SCHEMA, ANALYTICS_SCHEMA, PRODUCER_SCHEMA, CATEGORIES
} from '../schemas/index.js';
import { EVERGREEN } from './seeds.js';

/**
 * Agent registry: responsibility, kind, model tier, allowed tools, contract and escalation path.
 * "ai" agents make creative or analytical decisions; "service" agents are deterministic code.
 * No agent can publish, change settings or spend outside the budget guard: those are orchestrator powers.
 */
export const AGENTS = {
  executive_producer: { kind: 'ai', tier: 'routine', tools: [], schema: PRODUCER_SCHEMA, escalates: 'admin', does: 'Daily brief: pipeline health, risks, which episodes need a human.' },
  trend_intelligence: { kind: 'ai', tier: 'creative', tools: ['web_search'], schema: TREND_SCHEMA, escalates: 'editorial_planning', does: 'Finds AI news, tools, questions and misconceptions with cited sources; scores opportunities.' },
  audience_research: { kind: 'ai', tier: 'routine', tools: [], schema: AUDIENCE_SCHEMA, escalates: 'editorial_planning', does: 'Turns own analytics and archive into audience segments, questions and gaps.' },
  editorial_planning: { kind: 'ai', tier: 'creative', tools: [], schema: PLAN_SCHEMA, escalates: 'executive_producer', does: 'Fills the 30-day calendar from the ranked backlog, into series, without repeats.' },
  comedy_narrative: { kind: 'ai', tier: 'creative', tools: [], schema: COMEDY_SCHEMA, escalates: 'scriptwriting', does: 'Premise, humor mechanism, analogy and beats for an episode.' },
  scriptwriting: { kind: 'ai', tier: 'creative', tools: [], schema: SCRIPT_SCHEMA, escalates: 'fact_checking', does: 'Full script to the output contract, with verifiable claims listed.' },
  fact_checking: { kind: 'ai', tier: 'creative', tools: ['web_search'], schema: FACTCHECK_SCHEMA, escalates: 'admin (quarantine)', does: 'Verifies each claim against sources it actually retrieved.' },
  creative_direction: { kind: 'service', escalates: 'storyboard', does: 'Applies brand identity, palette, safe areas and templates (deterministic rules).' },
  storyboard: { kind: 'ai', tier: 'creative', tools: [], schema: STORYBOARD_SCHEMA, escalates: 'quality_assurance', does: 'Chooses a layout, on-screen content, camera move and transition for each scene.' },
  media_generation: { kind: 'service', escalates: 'quality_assurance', does: 'Renders graphics layers from brand templates and synthesizes original sound; registers assets.' },
  voiceover: { kind: 'service', escalates: 'quality_assurance', does: 'Text-to-speech per line with pronunciation dictionary; measures real durations.' },
  video_rendering: { kind: 'service', escalates: 'quality_assurance', does: 'FFmpeg assembly: motion, kinetic captions, audio mix, platform outputs.' },
  quality_assurance: { kind: 'ai+service', tier: 'creative', tools: [], schema: QA_SCHEMA, escalates: 'admin (quarantine)', does: 'Technical gates (encoding, sync, loudness, duplicates) plus editorial review.' },
  publishing: { kind: 'service', escalates: 'admin', does: 'Idempotent uploads to YouTube and Instagram through official APIs; verifies status.' },
  promotion: { kind: 'ai', tier: 'routine', tools: [], schema: PROMOTION_SCHEMA, escalates: 'publishing', does: 'Platform-specific titles, captions, hashtags, pinned comments and promo copy.' },
  analytics: { kind: 'ai+service', tier: 'routine', tools: [], schema: ANALYTICS_SCHEMA, escalates: 'editorial_planning', does: 'Collects platform metrics; finds patterns only with enough samples.' },
  cost_operations: { kind: 'service', escalates: 'admin', does: 'Budget enforcement, cost attribution, provider health and quota tracking.' }
};

const clamp = (n) => Math.max(0, Math.min(10, Math.round(Number(n) || 0)));
const json = (v) => JSON.stringify(v, null, 1);
const model = (ctx, tier) => (tier === 'routine' ? ctx.cfg.llm.routineModel : ctx.cfg.llm.creativeModel);
const seedFor = (topic) => EVERGREEN.find((s) => s.topic === topic) || EVERGREEN[Math.abs([...String(topic)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % EVERGREEN.length];

export const SCORE_WEIGHTS = {
  audience_relevance: 0.15, educational_value: 0.15, humor_potential: 0.12, timeliness: 0.08, visual_potential: 0.1,
  originality: 0.1, search_demand: 0.05, production_feasibility: 0.1, copyright_risk: -0.075, misinformation_risk: -0.075
};

/** Weighted 0-100 score. Search demand only counts when there was real data behind it. */
export function scoreOpportunity(o) {
  let total = 0, weight = 0;
  for (const [k, w] of Object.entries(SCORE_WEIGHTS)) {
    if (k === 'search_demand' && !o.search_demand_has_data) continue;
    total += w * clamp(o.scores[k]);
    if (w > 0) weight += w;
  }
  return Math.max(0, Math.round((total / weight) * 10 * 10) / 10);
}

// ---------- Trend intelligence ----------
export async function trendIntelligence(ctx, { recentTopics = [], date }) {
  const { data, retrievedUrls, mode } = await ctx.llm.call({
    agent: 'trend_intelligence', model: model(ctx, 'creative'), schema: TREND_SCHEMA, webSearch: true, effort: 'medium', estimateUsd: 0.4,
    system: `You are the Trend Intelligence Agent for "${ctx.brand.name}", a short-video channel that teaches AI concepts with humor to a general audience.
Find 6 to 10 content opportunities about artificial intelligence: recent developments, new tools, recurring audience questions, common misconceptions, and evergreen concepts.
Rules:
- Every "trend" or "tool" opportunity needs at least one evidence item whose source_url you actually opened via web_search, with a publication date if shown. Never invent metrics, view counts or popularity claims.
- If you have no real search-volume data, set search_demand to 0 and search_demand_has_data to false.
- Scores are integers 0-10. copyright_risk and misinformation_risk: 10 = high risk.
- Mark durability "temporary" for news that will be stale in weeks, "sustainable" otherwise.
- Avoid topics that require showing copyrighted footage, real people's likeness, or giving financial, medical or legal advice.`,
    user: `Today is ${date}. Recently covered topics (avoid repeats unless there is new value):\n${recentTopics.slice(0, 60).map((t) => `- ${t}`).join('\n') || '- none yet'}\n\nCategories: ${CATEGORIES.join(', ')}`,
    mock: () => ({
      opportunities: EVERGREEN.map((s) => ({
        topic: s.topic, category: s.category, kind: 'evergreen', angle: s.misconception, rationale: 'Evergreen seed topic (demo mode: no web research performed).',
        evidence: [], search_demand_has_data: false, durability: 'sustainable',
        scores: { audience_relevance: 8, educational_value: 9, humor_potential: 7, timeliness: 0, visual_potential: 8, originality: 6, search_demand: 0, production_feasibility: 9, copyright_risk: 1, misinformation_risk: 2 }
      }))
    })
  });
  const retrieved = new Set(retrievedUrls);
  return data.opportunities.map((o) => {
    // Deterministic guard against fabricated evidence: keep only sources the model really retrieved.
    const evidence = mode === 'live' ? o.evidence.filter((e) => retrieved.has(e.source_url)) : o.evidence;
    let kind = o.kind;
    const scores = Object.fromEntries(Object.entries(o.scores).map(([k, v]) => [k, clamp(v)]));
    if ((kind === 'trend' || kind === 'tool') && evidence.length === 0) { kind = 'evergreen'; scores.timeliness = 0; }
    if (!o.search_demand_has_data) scores.search_demand = 0;
    const out = { ...o, kind, evidence, scores };
    return { ...out, total: scoreOpportunity(out) };
  });
}

// ---------- Audience research ----------
export async function audienceResearch(ctx, { performance = [], archive = [] }) {
  const { data } = await ctx.llm.call({
    agent: 'audience_research', model: model(ctx, 'routine'), schema: AUDIENCE_SCHEMA, estimateUsd: 0.02,
    system: `You are the Audience Research Agent for "${ctx.brand.name}". From the channel's own performance data and archive, describe audience segments, recurring questions, misconceptions and educational gaps. If the data is thin, say so in evidence_note and keep suggestions general. Do not invent statistics.`,
    user: `Performance by episode (may be empty):\n${json(performance.slice(0, 50))}\n\nArchive topics:\n${archive.slice(0, 80).join('\n')}`,
    mock: () => ({
      segments: [{ id: 'everyday_people', needs: 'Plain-language explanations of AI they already use', preferred_formats: ['30-45s shorts', 'analogies'] }],
      recurring_questions: EVERGREEN.slice(0, 4).map((s) => s.topic + '?'),
      misconceptions: EVERGREEN.slice(0, 4).map((s) => s.misconception),
      educational_gaps: ['How to check AI answers'],
      evidence_note: 'Demo mode: no audience data yet.'
    })
  });
  return data;
}

// ---------- Editorial planning ----------
export async function editorialPlanning(ctx, { opportunities, dates, archive = [], series = [] }) {
  const { data } = await ctx.llm.call({
    agent: 'editorial_planning', model: model(ctx, 'creative'), schema: PLAN_SCHEMA, estimateUsd: 0.15, effort: 'low',
    system: `You are the Editorial Planning Agent for "${ctx.brand.name}". Plan exactly one episode per open date from the ranked opportunities (use their ids). Group related episodes into recurring series with short memorable names, mix categories across the week, and never repeat a concept already in the archive unless it adds clear new value. Each episode needs one learning objective that can be taught and verified in under 60 seconds.`,
    user: `Open dates: ${dates.join(', ')}\nExisting series: ${series.map((s) => s.name).join(', ') || 'none'}\nArchive (recent topics):\n${archive.slice(0, 80).join('\n') || 'none'}\n\nRanked opportunities:\n${json(opportunities.map((o) => ({ id: o.id, topic: o.topic, category: o.category, kind: o.kind, angle: o.angle, score: o.total })))}`,
    mock: () => ({
      episodes: dates.slice(0, opportunities.length).map((d, i) => {
        const o = opportunities[i];
        const s = seedFor(o.topic);
        return {
          opportunity_id: o.id, series_name: seriesName(s.category), category: s.category, audience: s.audience,
          learning_objective: s.objective, humor_mechanism: s.humor,
          next_episode_teaser: `Next: ${seedFor(opportunities[(i + 1) % opportunities.length].topic).topic.toLowerCase()}.`,
          distribution: { youtube: 'Shorts, Education category, series playlist', instagram: 'Reel shared to feed' }
        };
      })
    })
  });
  return data.episodes.slice(0, dates.length);
}
const seriesName = (cat) => ({ ai_fundamentals: 'AI 101 With Professor Circuit', ai_misconceptions: 'Lil Byte Gets It Wrong', ai_agents: 'Agents at Work', prompt_engineering: 'Prompt Gym', generative_ai: 'How Gen AI Works', ai_vs_traditional: 'AI or Not?' }[cat] || 'Robot Class');

// ---------- Comedy and narrative ----------
export async function comedyNarrative(ctx, { episode }) {
  const c = ctx.brand.characters;
  const { data } = await ctx.llm.call({
    agent: 'comedy_narrative', episodeId: episode.id, model: model(ctx, 'creative'), schema: COMEDY_SCHEMA, estimateUsd: 0.1,
    system: `You are the Comedy and Narrative Agent for "${ctx.brand.name}". Recurring characters: ${c.teacher.name} (${c.teacher.description}) and ${c.student.name} (${c.student.description}), plus an off-screen narrator.
Design the comedy for one 30-60 second episode. Humor must serve the lesson: the student's misunderstanding sets up the concept, the teacher's correction delivers it. No offensive humor, stereotypes, humiliation, real people or brands, or misleading statements. List things to avoid.`,
    user: `Topic: ${episode.topic}\nLearning objective: ${episode.learning_objective}\nAudience: ${episode.audience}\nPreferred mechanism: ${episode.humor_mechanism}`,
    mock: () => {
      const s = seedFor(episode.topic);
      return {
        premise: `${c.student.name} is sure that ${s.misconception.toLowerCase()}`, humor_mechanism: s.humor, analogy: s.analogy,
        running_joke: `${c.student.name} tries to download the answer.`,
        beats: [
          { purpose: 'hook', idea: 'Student states the misconception proudly' },
          { purpose: 'problem', idea: 'Teacher shows why that is wrong' },
          { purpose: 'explanation', idea: 'Three simple steps' },
          { purpose: 'analogy', idea: s.analogy },
          { purpose: 'payoff', idea: 'Student gets it, with a glitchy celebration' },
          { purpose: 'cta', idea: 'Teaser for next episode' }
        ],
        avoid: ['Mocking real companies', 'Implying AI is always right']
      };
    }
  });
  return data;
}

// ---------- Scriptwriting ----------
export async function scriptwriting(ctx, { episode, comedy, feedback = '' }) {
  const c = ctx.brand.characters;
  const { data } = await ctx.llm.call({
    agent: 'scriptwriting', episodeId: episode.id, model: model(ctx, 'creative'), schema: SCRIPT_SCHEMA, estimateUsd: 0.25, effort: 'high',
    system: `You are the Scriptwriting Agent for "${ctx.brand.name}", vertical videos of 30-60 seconds (about 75-150 spoken words in total).
Speakers: "teacher" = ${c.teacher.name}, "student" = ${c.student.name}, "narrator" = off-screen voice (${ctx.brand.voice.style}).
Structure, one or more scenes each, in this order: hook (first line must grab attention within 3 seconds), problem (relatable misconception or funny situation), explanation (simple, no unexplained jargon), analogy (memorable everyday comparison), payoff (the clear takeaway), cta (natural call to action or next-episode teaser).
Rules:
- Every factual statement must be true. List every checkable factual statement in "claims"; mark the ones the lesson depends on as critical.
- Lines are spoken by text-to-speech: short sentences, no emoji, no stage directions in "text". Put tone in "delivery". emphasis_words must be words that appear in that line.
- on_screen_text: at most 6 words. asset_prompts: original illustrations only, never real people, logos or copyrighted characters.
- sources: reputable references a fact-checker can use (official docs, papers, established publications). Leave empty rather than guess a URL.
- Humor must be kind and relevant; no stereotypes or misleading statements.`,
    user: `Topic: ${episode.topic}\nAudience: ${episode.audience}\nLearning objective: ${episode.learning_objective}\nComedy plan:\n${json(comedy)}\nNext episode teaser: ${episode.next_teaser || 'none'}${feedback ? `\n\nRevise to fix these review findings:\n${feedback}` : ''}`,
    mock: () => mockScript(ctx, episode, comedy)
  });
  return data;
}

function mockScript(ctx, episode, comedy) {
  const s = seedFor(episode.topic);
  const S = ctx.brand.characters.student.name;
  const L = (speaker, text, delivery, emphasis = []) => ({ speaker, text, delivery, emphasis_words: emphasis });
  const scene = (purpose, lines, on_screen_text, visual_description, sfx, transition, animation) =>
    ({ purpose, lines, on_screen_text, visual_description, animation, asset_prompts: [`Flat vector illustration, ${visual_description}, brand purple and yellow, no text`], sfx, transition });
  return {
    working_title: `${s.topic} (explained by robots)`,
    hook: `Professor, ${s.misconception.charAt(0).toLowerCase()}${s.misconception.slice(1)}`,
    learning_objective: s.objective,
    humor_mechanism: s.humor,
    scenes: [
      scene('hook', [L('student', `Professor! ${s.misconception}`, 'proud, fast', ['Professor']), L('teacher', 'Oh no. Sit down, Lil Byte.', 'deadpan')], 'Wait, what?', 'student robot proudly presenting a wrong idea, teacher robot facepalming', ['boing'], 'zoom', 'pop-in characters, shake on facepalm'),
      scene('problem', [L('teacher', 'That is the most common mistake people make about this.', 'patient', ['common']), L('student', 'Mistake? I have never made a mistake. Loading proof.', 'glitchy', ['never'])], 'Common mistake', 'chat window with a confident wrong answer', ['glitch'], 'glitch', 'chat bubbles type in'),
      scene('explanation', s.points.map((p, i) => L(i % 2 ? 'narrator' : 'teacher', p, 'clear, upbeat', [])), 'How it really works', 'three numbered steps building up', ['pop'], 'slide_left', 'steps appear one by one'),
      scene('analogy', [L('teacher', s.analogy, 'warm, vivid'), L('student', 'Oh. That makes my circuits feel warm.', 'amazed', ['warm'])], 'Think of it like this', 'split screen comparison of the analogy', ['ding'], 'slide_up', 'left and right panels slide in'),
      scene('payoff', [L('narrator', `So remember: ${s.claim}`, 'confident, slower', [])], s.stat.value + ' ' + s.stat.label, 'big number on screen', ['whoosh'], 'fade', 'number counts up'),
      scene('cta', [L('student', 'I understand everything now.', 'excited'), L('teacher', `${episode.next_teaser || ctx.brand.defaultCta}`, 'wink')], 'Follow for more', 'both robots waving', ['pop'], 'cut', 'logo bounce')
    ],
    claims: [{ text: s.claim, critical: true }],
    call_to_action: ctx.brand.defaultCta,
    next_episode_teaser: episode.next_teaser || '',
    music_direction: 'playful',
    subtitle_notes: `Highlight the key word in each cue. Spell ${S} consistently.`,
    sources: []
  };
}

// ---------- Fact checking ----------
export async function factChecking(ctx, { episode, script }) {
  const { data, retrievedUrls, mode } = await ctx.llm.call({
    agent: 'fact_checking', episodeId: episode.id, model: model(ctx, 'creative'), schema: FACTCHECK_SCHEMA, webSearch: true, estimateUsd: 0.35,
    system: `You are the Fact-Checking Agent for "${ctx.brand.name}". Verify every factual claim in a short educational script about AI.
For each claim, search for credible sources (official documentation, peer-reviewed papers, reputable publications), then give a verdict:
- supported: a retrieved source supports it (list the URLs you actually opened),
- contradicted: a credible source says otherwise (give a suggested_fix),
- unverifiable: you could not find support,
- opinion: it is clearly framed as opinion or humor and makes no factual claim.
Simplifications for a general audience are fine if they are not misleading. Also check spoken lines for factual statements missing from the claims list and add them.`,
    user: `Claims:\n${json(script.claims)}\n\nFull script lines:\n${script.scenes.flatMap((s) => s.lines.map((l) => `${l.speaker}: ${l.text}`)).join('\n')}`,
    mock: () => ({
      claims: script.claims.map((c) => ({ claim: c.text, verdict: 'supported', explanation: 'Demo mode: verified against the hand-written evergreen library, not a live search.', source_urls: [], suggested_fix: '' })),
      overall: 'pass', summary: 'Demo mode fact-check (no live sources).'
    })
  });
  const retrieved = new Set(retrievedUrls);
  const claims = data.claims.map((c) => {
    if (mode !== 'live' || c.verdict !== 'supported') return c;
    const urls = c.source_urls.filter((u) => retrieved.has(u));
    // A "supported" verdict without a source we actually retrieved is downgraded.
    return urls.length ? { ...c, source_urls: urls } : { ...c, verdict: 'unverifiable', explanation: `${c.explanation} (No retrieved source was cited.)` };
  });
  const critical = new Set(script.claims.filter((c) => c.critical).map((c) => c.text));
  const contradicted = claims.some((c) => c.verdict === 'contradicted');
  const criticalUnsupported = claims.some((c) => critical.has(c.claim) && c.verdict !== 'supported');
  const overall = contradicted ? 'fail' : criticalUnsupported ? 'needs_fix' : 'pass';
  return { ...data, claims, overall, mode };
}

// ---------- Storyboard ----------
export async function storyboard(ctx, { episode, script }) {
  const { data } = await ctx.llm.call({
    agent: 'storyboard', episodeId: episode.id, model: model(ctx, 'creative'), schema: STORYBOARD_SCHEMA, estimateUsd: 0.12,
    system: `You are the Storyboard Agent for "${ctx.brand.name}". Turn each script scene into one visual layout rendered by our templates (1080x1920; never draw or generate human faces, only the robot characters).
Layouts: title_card (big headline), kinetic_text (headline animates word by word), bento_grid (2-4 cells with icon, label, short detail), chat (simulated chat between a human and an AI, 2-4 messages), split_compare (left vs right, 2-3 points each), steps (2-4 numbered steps using cells), big_stat (one big value and label), character_moment (robots react).
Rules: exactly one storyboard scene per script scene, scene_index matching, in order. Every visual must reinforce what is being said. Text is short: headline at most 6 words, cell labels at most 3 words, details at most 8 words, chat messages at most 12 words. Fill unused fields with empty strings or arrays. Vary layouts; avoid using the same layout twice in a row. alt_text describes the frame for accessibility.`,
    user: `Topic: ${episode.topic}\nScenes:\n${json(script.scenes.map((s, i) => ({ scene_index: i, purpose: s.purpose, on_screen_text: s.on_screen_text, visual: s.visual_description, lines: s.lines.map((l) => `${l.speaker}: ${l.text}`) })))}`,
    mock: () => mockStoryboard(script)
  });
  // Deterministic repair: one board scene per script scene, in order.
  const byIndex = new Map(data.scenes.map((s) => [s.scene_index, s]));
  const fallback = mockStoryboard(script).scenes;
  return { ...data, scenes: script.scenes.map((_, i) => ({ ...(byIndex.get(i) || fallback[i]), scene_index: i })) };
}

function mockStoryboard(script) {
  const s = seedFor(script.working_title.replace(/ \(explained by robots\)$/, ''));
  const empty = { headline: '', subline: '', cells: [], chat: [], compare: { left_title: '', left_points: [], right_title: '', right_points: [] }, stat: { value: '', label: '' }, character: 'none', character_pose: 'explaining', camera: 'static', transition: 'cut', sfx: 'none', alt_text: '' };
  const layoutFor = {
    hook: (sc) => ({ layout: 'character_moment', headline: sc.on_screen_text, character: 'both', character_pose: 'facepalm', camera: 'slow_zoom_in', sfx: 'boing' }),
    problem: (sc) => ({ layout: 'chat', headline: sc.on_screen_text, chat: [{ from: 'human', text: 'Quick question about AI…' }, { from: 'ai', text: s.misconception }], character: 'student', character_pose: 'glitching', sfx: 'glitch', transition: 'glitch' }),
    explanation: (sc) => ({ layout: 'steps', headline: sc.on_screen_text, cells: s.points.map((p, i) => ({ icon: ['search', 'brain', 'bolt'][i % 3], label: `Step ${i + 1}`, detail: brief(p, 10) })), character: 'teacher', character_pose: 'explaining', camera: 'slow_zoom_in', transition: 'slide_left', sfx: 'pop' }),
    analogy: (sc) => ({ layout: 'split_compare', headline: sc.on_screen_text, compare: { left_title: 'What you think', left_points: [brief(s.misconception, 12)], right_title: 'What it is', right_points: [brief(s.analogy, 12)] }, transition: 'slide_up', sfx: 'ding' }),
    payoff: () => ({ layout: 'big_stat', headline: 'Remember', stat: s.stat, camera: 'slow_zoom_out', transition: 'fade', sfx: 'whoosh' }),
    cta: (sc) => ({ layout: 'title_card', headline: sc.on_screen_text, subline: 'Buzi AI Experience', character: 'both', character_pose: 'excited', sfx: 'pop' })
  };
  return {
    palette_variant: 'classic', music_mood: script.music_direction || 'playful',
    scenes: script.scenes.map((sc, i) => ({ ...empty, ...layoutFor[sc.purpose](sc), scene_index: i, alt_text: sc.visual_description }))
  };
}

// ---------- QA editorial review ----------
export async function qaReview(ctx, { episode, script, board, factcheck, technical }) {
  const { data } = await ctx.llm.call({
    agent: 'quality_assurance', episodeId: episode.id, model: model(ctx, 'creative'), schema: QA_SCHEMA, estimateUsd: 0.1,
    system: `You are the Quality Assurance Agent for "${ctx.brand.name}". Review a finished short video's script, storyboard, fact-check and technical report before publication.
Score each criterion 0-10. Any blocking issue (inaccuracy, offensive or misleading humor, unclear lesson, broken structure, missing hook, copyright risk, brand violation) must be listed in blocking_issues. Verdict: pass only if there are no blocking issues and every score is at least 6; regenerate_script or regenerate_storyboard if a rewrite would fix it; quarantine if a human must decide.`,
    user: `Episode: ${json({ id: episode.id, topic: episode.topic, objective: episode.learning_objective })}\nScript:\n${json(script)}\nStoryboard:\n${json(board)}\nFact-check:\n${json(factcheck)}\nTechnical checks:\n${json(technical)}`,
    mock: () => ({
      scores: { educational_clarity: 8, originality: 7, humor_relevance: 7, hook_quality: 8, narrative_coherence: 8, visual_relevance: 8, brand_consistency: 9, accessibility: 8, metadata_accuracy: 8 },
      blocking_issues: [], suggestions: ['Demo-mode review: run with a live model for a real editorial review.'], verdict: 'pass'
    })
  });
  const low = Object.entries(data.scores).filter(([, v]) => clamp(v) < 6).map(([k]) => k);
  if (data.verdict === 'pass' && (low.length || data.blocking_issues.length)) {
    return { ...data, verdict: 'regenerate_script', blocking_issues: [...data.blocking_issues, ...low.map((k) => `Score below 6: ${k}`)] };
  }
  return data;
}

// ---------- Promotion ----------
export async function promotion(ctx, { episode, script }) {
  const { data } = await ctx.llm.call({
    agent: 'promotion', episodeId: episode.id, model: model(ctx, 'routine'), schema: PROMOTION_SCHEMA, estimateUsd: 0.02,
    system: `You are the Promotion Agent for "${ctx.brand.name}" (${ctx.brand.handle}). Write platform-specific metadata; do not copy the same text across platforms.
YouTube Shorts: searchable title under 70 characters that matches the video honestly, a 2-4 sentence description with the key takeaway and series name, 8-15 relevant tags, 3-5 hashtags including #Shorts, a pinned comment that asks a genuine question.
Instagram Reels: caption whose first line is a hook, then the takeaway, a save-worthy tip and a question; 5-10 relevant hashtags only (no unrelated trending tags); cover_text of 2-5 words.
Promo: alternative hooks, a teaser, short captions, discussion prompts and community ideas. Never promise anything the video does not deliver. No engagement bait like "like if you agree".`,
    user: `Topic: ${episode.topic}\nSeries: ${episode.series_name || ''} #${episode.episode_number || ''}\nObjective: ${episode.learning_objective}\nHook: ${script.hook}\nTakeaway: ${script.claims.map((c) => c.text).join(' ')}\nNext: ${script.next_episode_teaser}`,
    mock: () => ({
      youtube: {
        title: script.working_title.slice(0, 68),
        description: `${script.learning_objective}\n\n${episode.series_name ? `Series: ${episode.series_name}. ` : ''}New AI lessons every day from Professor Circuit and Lil Byte.`,
        tags: ['ai', 'artificial intelligence', 'learn ai', 'ai explained', 'buzi ai experience', 'tech explained', episode.category.replace(/_/g, ' '), episode.topic.toLowerCase()],
        hashtags: ['#Shorts', '#AI', '#LearnAI'],
        pinned_comment: 'What AI question should Lil Byte get wrong next?'
      },
      instagram: { caption: `${script.hook}\n\n${script.learning_objective}\n\nSave this for later. What should we explain next?`, hashtags: ['#AI', '#LearnAI', '#ArtificialIntelligence', '#TechTips', '#AIExplained'], cover_text: episode.topic.split(' ').slice(0, 8).join(' ') },
      promo: { alt_hooks: [script.hook], teaser: script.next_episode_teaser, short_captions: [episode.topic], discussion_prompts: ['Did you believe this before watching?'], community_ideas: ['Poll: which myth should we bust next?'] }
    })
  });
  return data;
}

// ---------- Analytics ----------
export async function analyticsInsights(ctx, { rows, minSample = 5 }) {
  const { data } = await ctx.llm.call({
    agent: 'analytics', model: model(ctx, 'routine'), schema: ANALYTICS_SCHEMA, estimateUsd: 0.02,
    system: `You are the Analytics Agent for "${ctx.brand.name}". Find patterns in per-video performance by category, series, hook type, duration, humor mechanism, layout, publishing time and platform.
Only report a pattern when at least ${minSample} videos support it; give the sample size. Do not recommend significant changes from one unusual video. Never recommend trading accuracy, originality or brand integrity for engagement. Set insufficient_data to true when there are fewer than ${minSample * 2} videos with metrics. apply_automatically may be true only for small, reversible tweaks (e.g. publishing time), never for content policy.`,
    user: `Per-video rows (platform metric definitions differ: YouTube "views" vs Instagram "plays"):\n${json(rows.slice(0, 200))}`,
    mock: () => ({ summary: rows.length ? `${rows.length} videos with metrics.` : 'No metrics yet.', findings: [], recommendations: [], insufficient_data: true })
  });
  // Enforce the minimum sample size in code, whatever the model says.
  const findings = data.findings.filter((f) => f.sample_size >= minSample);
  const insufficient = data.insufficient_data || rows.length < minSample * 2;
  return { ...data, findings, insufficient_data: insufficient, recommendations: insufficient ? data.recommendations.map((r) => ({ ...r, apply_automatically: false })) : data.recommendations };
}

// ---------- Executive producer ----------
export async function executiveBrief(ctx, { status }) {
  const { data } = await ctx.llm.call({
    agent: 'executive_producer', model: model(ctx, 'routine'), schema: PRODUCER_SCHEMA, estimateUsd: 0.02,
    system: `You are the Executive Producer Agent for "${ctx.brand.name}". Write a short daily brief for the human administrator from the pipeline status: what is on track, what is at risk (buffer below 7 days, failed or quarantined episodes, budget, expiring credentials) and which episodes need a human. You cannot take actions; you only recommend.`,
    user: json(status),
    mock: () => ({
      brief: `Buffer: ${status.bufferDays} day(s) of approved or ready content. ${status.quarantined} quarantined, ${status.failed} failed. Spend today $${status.spentToday.toFixed(2)}.`,
      risks: status.bufferDays < 7 ? ['Content buffer is below 7 days.'] : [],
      escalations: status.quarantinedIds.map((id) => ({ episode_id: id, reason: 'Quarantined: needs review' })),
      priorities: ['Keep the buffer at 7 days', 'Review quarantined episodes']
    })
  });
  return data;
}

/** Shorten card text at a phrase boundary, never mid-thought without an ellipsis. */
function brief(text, maxWords) {
  const clause = String(text).split(/[,.;:\u2014]/)[0].trim();
  const words = clause.split(/\s+/);
  return words.length <= maxWords ? clause : `${words.slice(0, maxWords).join(' ')}\u2026`;
}
export { seedFor };
