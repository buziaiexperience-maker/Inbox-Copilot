// Production state machine. Only the transitions listed here are allowed.

export const PIPELINE = [
  'IDEA', 'RESEARCHED', 'SCRIPTED', 'FACT_CHECKED', 'STORYBOARDED', 'ASSETS_READY',
  'RENDERED', 'QA_PASSED', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'VERIFIED', 'ANALYZED'
];
export const SIDE = ['FAILED', 'QUARANTINED', 'CANCELLED'];
export const STATES = [...PIPELINE, ...SIDE];

const next = Object.fromEntries(PIPELINE.slice(0, -1).map((s, i) => [s, PIPELINE[i + 1]]));

/** Which earlier stage to go back to when regenerating. */
export const REWIND_TO = ['IDEA', 'RESEARCHED', 'SCRIPTED', 'FACT_CHECKED', 'STORYBOARDED', 'ASSETS_READY'];

export function allowed(from, to) {
  if (from === to) return false;
  if (from === 'CANCELLED') return false;
  if (to === 'CANCELLED') return !['PUBLISHED', 'VERIFIED', 'ANALYZED'].includes(from);
  if (to === 'FAILED' || to === 'QUARANTINED') return PIPELINE.includes(from) || from === 'FAILED';
  if (from === 'FAILED' || from === 'QUARANTINED') return PIPELINE.includes(to) && PIPELINE.indexOf(to) <= PIPELINE.indexOf('APPROVED');
  if (next[from] === to) return true;
  // Regeneration: before publishing, content can be sent back to an earlier creative stage.
  if (PIPELINE.indexOf(from) <= PIPELINE.indexOf('APPROVED') && REWIND_TO.includes(to)) return PIPELINE.indexOf(to) < PIPELINE.indexOf(from);
  // Partial publish: SCHEDULED/PUBLISHED can stay put while another platform catches up (handled per platform).
  return false;
}

export const nextState = (s) => next[s] || null;

export class TransitionError extends Error {
  constructor(from, to) { super(`Transition ${from} -> ${to} is not allowed`); this.code = 'BAD_TRANSITION'; }
}
