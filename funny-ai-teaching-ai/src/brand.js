// Default brand identity. Every value can be overridden from the dashboard (settings key "brand").

export const DEFAULT_BRAND = {
  name: 'Funny AI Teaching',
  handle: '@FunnyAITeaching',
  tagline: 'AI, explained by AI. Badly, then correctly.',
  colors: {
    background: '#14102B',
    backgroundAlt: '#231A4F',
    primary: '#7C5CFF',
    accent: '#FFD23F',
    teacher: '#5EEAD4',
    student: '#FF8FAB',
    text: '#FFFFFF',
    muted: '#B9B3DA',
    good: '#4ADE80',
    bad: '#F87171'
  },
  palettes: {
    classic: { background: '#14102B', backgroundAlt: '#231A4F' },
    night: { background: '#0B1324', backgroundAlt: '#142849' },
    sunny: { background: '#2A1240', backgroundAlt: '#5B1E5E' }
  },
  font: 'Inter',
  characters: {
    teacher: { name: 'Professor Circuit', description: 'tall teal robot with a chalkboard screen face and a tiny graduation cap; confident, dramatic, kind' },
    student: { name: 'Lil Byte', description: 'small round pink robot with one big eye and a blinking antenna; literal-minded, eager, glitches when confused' },
    narrator: { name: 'Narrator', description: 'off-screen voice; energetic, witty, warm' }
  },
  captions: { maxWordsPerCue: 4, highlightColor: '#FFD23F', fontSize: 78, safeBottomPx: 420 },
  safeArea: { top: 220, bottom: 380, sides: 90 },
  voice: { style: 'energetic, conversational, witty, confident, approachable' },
  pronunciations: {
    'LLM': 'L L M', 'LLMs': 'L L Ms', 'GPU': 'G P U', 'API': 'A P I', 'AI': 'A I', 'RAG': 'rag',
    'GPT': 'G P T', 'JSON': 'jay son', 'SQL': 'sequel', 'ChatGPT': 'chat G P T', 'NLP': 'N L P', 'AGI': 'A G I'
  },
  defaultCta: 'Follow for more AI, explained by AI.',
  defaultHashtags: ['#AI', '#LearnAI', '#ArtificialIntelligence', '#TechExplained']
};

export function brandFrom(db) {
  const o = db?.getSetting('brand') || {};
  return {
    ...DEFAULT_BRAND, ...o,
    colors: { ...DEFAULT_BRAND.colors, ...(o.colors || {}) },
    characters: { ...DEFAULT_BRAND.characters, ...(o.characters || {}) },
    captions: { ...DEFAULT_BRAND.captions, ...(o.captions || {}) },
    safeArea: { ...DEFAULT_BRAND.safeArea, ...(o.safeArea || {}) },
    pronunciations: { ...DEFAULT_BRAND.pronunciations, ...(o.pronunciations || {}) }
  };
}
