// Default brand identity. Every value can be overridden from the dashboard (settings key "brand").

export const DEFAULT_BRAND = {
  name: 'Buzi AI Experience',
  handle: '@buziaiexperience',
  tagline: 'AI, explained so anybody can use it.',
  colors: {
    background: '#0A0A0A',
    backgroundAlt: '#1C1609',
    primary: '#C9972F',
    accent: '#F5C542',
    teacher: '#5EEAD4',
    student: '#FF8FAB',
    text: '#FFFFFF',
    muted: '#C8BC9F',
    good: '#4ADE80',
    bad: '#F87171'
  },
  // Gold on black, like the Buzi AI Experience logo. Keys are fixed (the storyboard agent picks one).
  palettes: {
    classic: { background: '#0A0A0A', backgroundAlt: '#1C1609' },
    night: { background: '#050505', backgroundAlt: '#16130C' },
    sunny: { background: '#120C02', backgroundAlt: '#2A1D06' }
  },
  font: 'Inter',
  characters: {
    teacher: { name: 'Professor Circuit', description: 'tall teal robot with a chalkboard screen face and a tiny graduation cap; confident, dramatic, kind' },
    student: { name: 'Lil Byte', description: 'small round pink robot with one big eye and a blinking antenna; literal-minded, eager, glitches when confused' },
    narrator: { name: 'Narrator', description: 'off-screen voice; energetic, witty, warm' }
  },
  captions: { maxWordsPerCue: 4, highlightColor: '#F5C542', fontSize: 78, safeBottomPx: 420 },
  // Optional circular host window (Buzi, or his licensed AI clone) in the bottom-left corner, the side
  // neither Shorts nor Reels covers with buttons. Captions move right while it is shown.
  host: { enabled: false, size: 300, left: 60, video: '' },
  safeArea: { top: 220, bottom: 380, sides: 90 },
  voice: { style: 'energetic, conversational, witty, confident, approachable' },
  pronunciations: {
    'LLM': 'L L M', 'LLMs': 'L L Ms', 'GPU': 'G P U', 'API': 'A P I', 'AI': 'A I', 'RAG': 'rag',
    'GPT': 'G P T', 'JSON': 'jay son', 'SQL': 'sequel', 'ChatGPT': 'chat G P T', 'NLP': 'N L P', 'AGI': 'A G I'
  },
  defaultCta: 'Follow Buzi AI Experience for more.',
  defaultHashtags: ['#BuziAIExperience', '#AI', '#LearnAI', '#ArtificialIntelligence', '#TechExplained']
};

export function brandFrom(db) {
  const o = db?.getSetting('brand') || {};
  return {
    ...DEFAULT_BRAND, ...o,
    colors: { ...DEFAULT_BRAND.colors, ...(o.colors || {}) },
    characters: { ...DEFAULT_BRAND.characters, ...(o.characters || {}) },
    captions: { ...DEFAULT_BRAND.captions, ...(o.captions || {}) },
    host: { ...DEFAULT_BRAND.host, ...(o.host || {}) },
    safeArea: { ...DEFAULT_BRAND.safeArea, ...(o.safeArea || {}) },
    pronunciations: { ...DEFAULT_BRAND.pronunciations, ...(o.pronunciations || {}) }
  };
}
