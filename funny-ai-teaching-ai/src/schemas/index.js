// Output contracts for every AI agent. They are sent to the model as structured-output
// schemas and re-validated locally with Ajv before anything is stored.
// Numeric ranges are checked in code (see agents/*), because structured outputs
// only accept a subset of JSON Schema.

export const CATEGORIES = [
  'ai_fundamentals', 'ai_agents', 'generative_ai', 'prompt_engineering', 'ai_automation', 'ai_productivity',
  'ai_tools', 'ai_for_business', 'ai_for_everyday_people', 'ai_misconceptions', 'funny_ai_failures',
  'ai_news', 'responsible_ai', 'ai_vs_traditional'
];
export const HUMOR_MECHANISMS = [
  'exaggeration', 'unexpected_comparison', 'workplace_humor', 'personification', 'expectation_vs_reality',
  'satire', 'situational', 'visual_irony', 'running_joke', 'recurring_character'
];
export const AUDIENCES = ['everyday_people', 'beginners', 'professionals', 'business_owners', 'students', 'developers'];
export const SPEAKERS = ['teacher', 'student', 'narrator'];
export const PURPOSES = ['hook', 'problem', 'explanation', 'analogy', 'payoff', 'cta'];
export const LAYOUTS = ['title_card', 'kinetic_text', 'bento_grid', 'chat', 'split_compare', 'steps', 'big_stat', 'character_moment'];
export const TRANSITIONS = ['cut', 'fade', 'slide_left', 'slide_up', 'zoom', 'glitch'];
export const ICONS = ['brain', 'robot', 'chat', 'gear', 'bolt', 'book', 'warning', 'check', 'cross', 'search', 'chart', 'clock', 'lock', 'sparkles', 'database', 'arrow', 'question', 'lightbulb', 'coffee', 'money'];
export const SFX = ['whoosh', 'pop', 'ding', 'buzz', 'glitch', 'boing', 'tick', 'none'];
export const MUSIC_MOODS = ['playful', 'curious', 'upbeat', 'chill', 'dramatic'];

const s = { type: 'string' };
const i = { type: 'integer' };
const b = { type: 'boolean' };
const list = (items) => ({ type: 'array', items });
const e = (values) => ({ type: 'string', enum: values });
export const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const source = obj({ title: s, url: s });

export const TREND_SCHEMA = obj({
  opportunities: list(obj({
    topic: s,
    category: e(CATEGORIES),
    kind: e(['trend', 'evergreen', 'question', 'misconception', 'tool']),
    angle: s,
    rationale: s,
    evidence: list(obj({ claim: s, source_url: s, source_title: s, published: s })),
    scores: obj({
      audience_relevance: i, educational_value: i, humor_potential: i, timeliness: i, visual_potential: i,
      originality: i, search_demand: i, production_feasibility: i, copyright_risk: i, misinformation_risk: i
    }),
    search_demand_has_data: b,
    durability: e(['temporary', 'sustainable'])
  }))
});

export const AUDIENCE_SCHEMA = obj({
  segments: list(obj({ id: e(AUDIENCES), needs: s, preferred_formats: list(s) })),
  recurring_questions: list(s),
  misconceptions: list(s),
  educational_gaps: list(s),
  evidence_note: s
});

export const PLAN_SCHEMA = obj({
  episodes: list(obj({
    opportunity_id: s,
    series_name: s,
    category: e(CATEGORIES),
    audience: e(AUDIENCES),
    learning_objective: s,
    humor_mechanism: e(HUMOR_MECHANISMS),
    next_episode_teaser: s,
    distribution: obj({ youtube: s, instagram: s })
  }))
});

export const COMEDY_SCHEMA = obj({
  premise: s,
  humor_mechanism: e(HUMOR_MECHANISMS),
  analogy: s,
  running_joke: s,
  beats: list(obj({ purpose: e(PURPOSES), idea: s })),
  avoid: list(s)
});

const line = obj({ speaker: e(SPEAKERS), text: s, emphasis_words: list(s), delivery: s });

export const SCRIPT_SCHEMA = obj({
  working_title: s,
  hook: s,
  learning_objective: s,
  humor_mechanism: e(HUMOR_MECHANISMS),
  scenes: list(obj({
    purpose: e(PURPOSES),
    lines: list(line),
    on_screen_text: s,
    visual_description: s,
    animation: s,
    asset_prompts: list(s),
    sfx: list(e(SFX)),
    transition: e(TRANSITIONS)
  })),
  claims: list(obj({ text: s, critical: b })),
  call_to_action: s,
  next_episode_teaser: s,
  music_direction: e(MUSIC_MOODS),
  subtitle_notes: s,
  sources: list(source)
});

export const FACTCHECK_SCHEMA = obj({
  claims: list(obj({
    claim: s,
    verdict: e(['supported', 'contradicted', 'unverifiable', 'opinion']),
    explanation: s,
    source_urls: list(s),
    suggested_fix: s
  })),
  overall: e(['pass', 'needs_fix', 'fail']),
  summary: s
});

export const STORYBOARD_SCHEMA = obj({
  palette_variant: e(['classic', 'night', 'sunny']),
  music_mood: e(MUSIC_MOODS),
  scenes: list(obj({
    scene_index: i,
    layout: e(LAYOUTS),
    headline: s,
    subline: s,
    cells: list(obj({ icon: e(ICONS), label: s, detail: s })),
    chat: list(obj({ from: e(['human', 'ai']), text: s })),
    compare: obj({ left_title: s, left_points: list(s), right_title: s, right_points: list(s) }),
    stat: obj({ value: s, label: s }),
    character: e(['teacher', 'student', 'both', 'none']),
    character_pose: e(['explaining', 'confused', 'excited', 'facepalm', 'thinking', 'glitching']),
    camera: e(['static', 'slow_zoom_in', 'slow_zoom_out', 'pan_left', 'pan_right']),
    transition: e(TRANSITIONS),
    sfx: e(SFX),
    alt_text: s
  }))
});

export const QA_SCHEMA = obj({
  scores: obj({
    educational_clarity: i, originality: i, humor_relevance: i, hook_quality: i, narrative_coherence: i,
    visual_relevance: i, brand_consistency: i, accessibility: i, metadata_accuracy: i
  }),
  blocking_issues: list(s),
  suggestions: list(s),
  verdict: e(['pass', 'regenerate_script', 'regenerate_storyboard', 'quarantine'])
});

export const PROMOTION_SCHEMA = obj({
  youtube: obj({ title: s, description: s, tags: list(s), hashtags: list(s), pinned_comment: s }),
  instagram: obj({ caption: s, hashtags: list(s), cover_text: s }),
  promo: obj({ alt_hooks: list(s), teaser: s, short_captions: list(s), discussion_prompts: list(s), community_ideas: list(s) })
});

export const ANALYTICS_SCHEMA = obj({
  summary: s,
  findings: list(obj({ dimension: s, observation: s, sample_size: i, confidence: e(['low', 'medium', 'high']) })),
  recommendations: list(obj({ change: s, reason: s, apply_automatically: b })),
  insufficient_data: b
});

export const PRODUCER_SCHEMA = obj({
  brief: s,
  risks: list(s),
  escalations: list(obj({ episode_id: s, reason: s })),
  priorities: list(s)
});
