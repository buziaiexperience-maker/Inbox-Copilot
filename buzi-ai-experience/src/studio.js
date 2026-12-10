import Anthropic from '@anthropic-ai/sdk';

export const MODEL = () => process.env.MODEL_CREATIVE || process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';

export const LENGTHS = {
  short: { label: 'Short (60s)', seconds: 60, scenes: '3 to 4' },
  standard: { label: 'Standard (3 min)', seconds: 180, scenes: '5 to 7' },
  long: { label: 'Deep dive (8 min)', seconds: 480, scenes: '8 to 12' }
};
export const AUDIENCES = ['kids', 'beginners', 'intermediate', 'advanced'];
export const HUMOR = ['silly', 'deadpan', 'chaotic', 'wholesome', 'sarcastic'];

export const DEFAULT_TEACHER = 'Professor Circuit';
export const DEFAULT_STUDENT = 'Lil Byte';

const str = { type: 'string' };
const strList = { type: 'array', items: str };
const obj = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
});

const line = obj({ speaker: str, line: str, delivery: str });

/** JSON schema the model's answer must follow (structured outputs). */
export const SCRIPT_SCHEMA = obj({
  title_options: strList,
  hook: str,
  characters: { type: 'array', items: obj({ name: str, role: str, personality: str, voice: str, look: str }) },
  scenes: {
    type: 'array',
    items: obj({
      heading: str,
      duration_seconds: { type: 'integer' },
      visual: str,
      image_prompt: str,
      on_screen_text: str,
      sfx: strList,
      lines: { type: 'array', items: line }
    })
  },
  key_takeaways: strList,
  youtube: obj({ description: str, tags: strList, thumbnail_text: str, thumbnail_prompt: str, pinned_comment: str }),
  shorts_cut: obj({ hook: str, lines: { type: 'array', items: obj({ speaker: str, line: str }) } }),
  runtime_seconds: { type: 'integer' }
});

/** Clean and bound the user's form input. */
export function parseRequest(body = {}) {
  const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const topic = clip(body.topic, 200);
  if (!topic) throw Object.assign(new Error('Please enter a topic.'), { status: 400 });
  return {
    topic,
    length: LENGTHS[body.length] ? body.length : 'standard',
    audience: AUDIENCES.includes(body.audience) ? body.audience : 'beginners',
    humor: HUMOR.includes(body.humor) ? body.humor : 'silly',
    teacher: clip(body.teacher, 40) || DEFAULT_TEACHER,
    student: clip(body.student, 40) || DEFAULT_STUDENT,
    notes: clip(body.notes, 500)
  };
}

export function systemPrompt() {
  return `You write scripts for "Buzi AI Experience", a YouTube and Instagram channel hosted by Buzi. In every video an AI teacher explains a real topic to an AI student who keeps misunderstanding it in funny ways. Viewers laugh and walk away actually understanding the topic.

Rules:
- The teaching must be correct. Every joke either comes from the student's misunderstanding, which the teacher then corrects, or from the characters' AI personalities (literal-minded, overconfident, glitching, buffering, getting distracted by data). Never leave a wrong idea uncorrected.
- Faceless format: no human presenter on camera. Every scene needs a "visual" describing what is on screen (animated characters, diagrams, stock b-roll, screen recordings, kinetic text) and an "image_prompt" a creator can paste into an image or video generator. Keep the two characters visually consistent across prompts.
- The first 5 seconds must hook the viewer. Put that opening in "hook" and make it the first line of scene 1.
- Lines are written for text-to-speech voiceover: short spoken sentences, no stage directions inside "line", no emoji. Put how to say it (pace, tone, pauses) in "delivery".
- Use only the two named characters as speakers.
- Keep it brand-safe and family-friendly. No real people, no trademarked characters, no mocking real companies.
- "duration_seconds" of all scenes should add up to "runtime_seconds", close to the target length.
- Give 5 title options under 70 characters, 10 to 15 tags, a description of 2 to 4 short paragraphs that ends with a call to subscribe, thumbnail text of 2 to 4 words, and a pinned comment that asks viewers a question.
- "shorts_cut" is a stand-alone 30 to 45 second vertical version: the single funniest exchange plus the core idea.`;
}

export function userPrompt(r) {
  const len = LENGTHS[r.length];
  return `Write a video script.
Topic: ${r.topic}
Target length: ${len.label}, about ${len.seconds} seconds, ${len.scenes} scenes
Audience level: ${r.audience}
Humor style: ${r.humor}
Teacher AI: ${r.teacher}
Student AI: ${r.student}${r.notes ? `\nCreator notes: ${r.notes}` : ''}`;
}

let client;
export const liveAvailable = () => Boolean(process.env.ANTHROPIC_API_KEY) && process.env.MOCK !== '1';

export async function generateScript(request) {
  if (!liveAvailable()) return { script: mockScript(request), mode: 'demo' };
  client ||= new Anthropic();
  const msg = await client.beta.messages
    .stream({
      model: MODEL(),
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCRIPT_SCHEMA } },
      system: systemPrompt(),
      messages: [{ role: 'user', content: userPrompt(request) }]
    })
    .finalMessage();

  if (msg.stop_reason === 'refusal') {
    throw Object.assign(new Error('The AI declined this topic. Try a different topic.'), { status: 422 });
  }
  if (msg.stop_reason === 'max_tokens') {
    throw Object.assign(new Error('The script came back cut off. Try a shorter length.'), { status: 502 });
  }
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Object.assign(new Error('The AI returned an unreadable script. Please try again.'), { status: 502 });
  }
  return { script: normalize(data, request), mode: 'live', model: msg.model, usage: msg.usage };
}

/** Make sure every field the page relies on exists, whatever came back. */
export function normalize(s = {}, r = {}) {
  const arr = (v) => (Array.isArray(v) ? v : []);
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const scenes = arr(s.scenes).map((sc, i) => ({
    heading: text(sc.heading) || `Scene ${i + 1}`,
    duration_seconds: Number.isFinite(sc.duration_seconds) ? Math.max(0, Math.round(sc.duration_seconds)) : 0,
    visual: text(sc.visual),
    image_prompt: text(sc.image_prompt),
    on_screen_text: text(sc.on_screen_text),
    sfx: arr(sc.sfx).map(text).filter(Boolean),
    lines: arr(sc.lines)
      .map((l) => ({ speaker: text(l.speaker), line: text(l.line), delivery: text(l.delivery) }))
      .filter((l) => l.line)
  }));
  const sum = scenes.reduce((t, sc) => t + sc.duration_seconds, 0);
  const yt = s.youtube || {};
  return {
    topic: r.topic || '',
    title_options: arr(s.title_options).map(text).filter(Boolean),
    hook: text(s.hook),
    characters: arr(s.characters).map((c) => ({
      name: text(c.name), role: text(c.role), personality: text(c.personality), voice: text(c.voice), look: text(c.look)
    })),
    scenes,
    key_takeaways: arr(s.key_takeaways).map(text).filter(Boolean),
    youtube: {
      description: text(yt.description),
      tags: arr(yt.tags).map(text).filter(Boolean),
      thumbnail_text: text(yt.thumbnail_text),
      thumbnail_prompt: text(yt.thumbnail_prompt),
      pinned_comment: text(yt.pinned_comment)
    },
    shorts_cut: {
      hook: text(s.shorts_cut?.hook),
      lines: arr(s.shorts_cut?.lines).map((l) => ({ speaker: text(l.speaker), line: text(l.line) })).filter((l) => l.line)
    },
    runtime_seconds: sum || (Number.isFinite(s.runtime_seconds) ? s.runtime_seconds : 0)
  };
}

/** Sample script used when no API key is set, so the app can be tried end to end. */
export function mockScript(r) {
  const T = r.teacher || DEFAULT_TEACHER;
  const S = r.student || DEFAULT_STUDENT;
  const topic = r.topic || 'how the internet works';
  return normalize({
    title_options: [
      `An AI Tries to Learn ${topic} (It Goes Badly)`,
      `${S} vs ${topic}: Round 1`,
      `My AI Student Thinks ${topic} Is a Snack`,
      `${topic} Explained by Two Confused Robots`,
      `I Taught a Robot ${topic}. It Taught Me Patience.`
    ],
    hook: `${S}, today we're learning ${topic}. ... ${S}? Why are you trying to download it?`,
    characters: [
      { name: T, role: 'teacher', personality: 'Overconfident, dramatic, secretly very kind', voice: 'Deep, theatrical, slightly too slow', look: 'Tall chrome robot with a chalkboard screen for a face and a tiny graduation cap' },
      { name: S, role: 'student', personality: 'Literal-minded, eager, buffers when confused', voice: 'High, fast, cheerful', look: 'Small round robot with one big blue eye and an antenna that blinks when thinking' }
    ],
    scenes: [
      {
        heading: 'The hook', duration_seconds: 12,
        visual: `Classroom made of circuit boards. ${T} at a glowing chalkboard; ${S} tries to plug a USB cable into the word "${topic}".`,
        image_prompt: `Cute 3D cartoon, small round robot with one big blue eye plugging a USB cable into floating glowing text, tall chrome teacher robot facepalming, circuit-board classroom, bright colors`,
        on_screen_text: topic.toUpperCase(),
        sfx: ['dial-up modem screech', 'record scratch'],
        lines: [
          { speaker: T, line: `${S}, today we're learning ${topic}.`, delivery: 'grand, proud' },
          { speaker: S, line: 'Downloading now. Estimated time: four hundred years.', delivery: 'cheerful, fast' },
          { speaker: T, line: 'That is not how learning works.', delivery: 'flat, tired' }
        ]
      },
      {
        heading: 'The big idea', duration_seconds: 40,
        visual: 'Simple animated diagram builds up step by step while the robots react in a corner bubble.',
        image_prompt: 'Clean flat infographic style diagram, pastel colors, small cartoon robot pointing at it with a laser pointer',
        on_screen_text: 'THE BIG IDEA',
        sfx: ['whoosh', 'pop'],
        lines: [
          { speaker: T, line: `Here is the big idea behind ${topic}, in one sentence.`, delivery: 'calm, clear' },
          { speaker: S, line: 'One sentence? I was promised a terabyte.', delivery: 'disappointed' },
          { speaker: T, line: 'Small ideas first. Then we stack them.', delivery: 'patient' }
        ]
      },
      {
        heading: 'The misunderstanding', duration_seconds: 45,
        visual: `${S} acts out a wrong version of the idea; the screen glitches red, then ${T} rewinds it.`,
        image_prompt: 'Cartoon robot proudly doing something wrong, red glitch effect, VHS rewind lines',
        on_screen_text: 'WRONG (but funny)',
        sfx: ['error buzzer', 'tape rewind'],
        lines: [
          { speaker: S, line: 'So it works by magic. Got it.', delivery: 'very confident' },
          { speaker: T, line: 'No. It looks like magic because the steps are fast. Let me slow it down.', delivery: 'gentle correction' }
        ]
      },
      {
        heading: 'Wrap-up', duration_seconds: 23,
        visual: 'Both robots high-five; confetti made of ones and zeros.',
        image_prompt: 'Two cute cartoon robots high-fiving, binary-code confetti, warm lighting',
        on_screen_text: 'SUBSCRIBE FOR MORE ROBOT CLASS',
        sfx: ['confetti pop', 'cheer'],
        lines: [
          { speaker: S, line: `I understand ${topic} now. Can I download the subscribe button?`, delivery: 'excited' },
          { speaker: T, line: 'You press it. Like everyone watching should.', delivery: 'wink, to camera' }
        ]
      }
    ],
    key_takeaways: [`What ${topic} is, in one sentence`, 'Why it only looks like magic', 'The common mistake to avoid'],
    youtube: {
      description: `${T} tries to teach ${S} ${topic}. ${S} has other ideas.\n\nThis is a demo script made without an API key. Add your Anthropic API key to get a full, accurate script for any topic.\n\nSubscribe for more lessons from two very confused robots.`,
      tags: ['ai', 'buzi ai experience', 'explained', 'learn', 'education', 'robots', 'animation', topic],
      thumbnail_text: 'ROBOT CLASS',
      thumbnail_prompt: 'Big-eyed cartoon robot looking shocked at a chalkboard, bold yellow background, high contrast, YouTube thumbnail style',
      pinned_comment: `What topic should ${S} fail to learn next?`
    },
    shorts_cut: {
      hook: `This robot tried to download ${topic}.`,
      lines: [
        { speaker: T, line: `${S}, today we're learning ${topic}.` },
        { speaker: S, line: 'Downloading now. Estimated time: four hundred years.' },
        { speaker: T, line: 'That is not how learning works.' }
      ]
    },
    runtime_seconds: 120
  }, r);
}
