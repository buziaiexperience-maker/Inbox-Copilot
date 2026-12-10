import path from 'node:path';
import { run, ffmpeg, durationOf } from './exec.js';

/** Replace technical terms with how they should be spoken. Whole words only. */
export function applyPronunciations(text, dict) {
  let out = text;
  for (const [term, say] of Object.entries(dict).sort((a, b) => b[0].length - a[0].length)) {
    out = out.replace(new RegExp(`(?<![\\w-])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'), say);
  }
  return out;
}

/** Map a delivery note ("fast, excited", "slower") to speech rate and pitch adjustments. */
export function prosody(delivery = '', base = 165) {
  const d = delivery.toLowerCase();
  let rate = base, pitch = 50;
  if (/fast|excited|rapid|panic/.test(d)) rate += 25;
  if (/slow|calm|patient|deadpan|serious/.test(d)) rate -= 20;
  if (/excited|proud|amazed|cheer/.test(d)) pitch += 12;
  if (/deadpan|flat|tired|serious/.test(d)) pitch -= 10;
  return { rate: Math.max(110, Math.min(230, rate)), pitch: Math.max(0, Math.min(99, pitch)) };
}

/**
 * Text-to-speech provider interface: synth({ text, voice, delivery, out }) -> { file, duration }.
 * "espeak" runs locally at no cost and fits the robot characters; production voices from a hosted
 * provider plug in here (see docs/PROVIDERS.md).
 */
export function ttsProvider(cfg, brand) {
  const voices = { teacher: cfg.tts.teacherVoice, student: cfg.tts.studentVoice, narrator: cfg.tts.narratorVoice };
  if (cfg.tts.provider === 'mock') {
    return {
      name: 'mock-silence', license: 'original',
      async synth({ text, out }) {
        const dur = Math.max(0.8, text.split(/\s+/).length / 2.6);
        await ffmpeg(['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono`, '-t', dur.toFixed(2), out]);
        return { file: out, duration: dur };
      }
    };
  }
  return {
    name: 'espeak-ng', license: 'tts-espeak-ng',
    async synth({ text, speaker, delivery, out }) {
      const spoken = applyPronunciations(text, brand.pronunciations);
      const { rate, pitch } = prosody(delivery, cfg.tts.wordsPerMinute);
      const raw = out.replace(/\.wav$/, '.raw.wav');
      await run('espeak-ng', ['-v', voices[speaker] || voices.narrator, '-s', String(rate), '-p', String(pitch + (speaker === 'student' ? 15 : 0)), '-w', raw, spoken]);
      // Resample to 48 kHz, trim edge silence, gentle EQ so the robot voices are less harsh.
      await ffmpeg(['-i', raw, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,highpass=f=90,lowpass=f=9000,aresample=48000', '-ac', '1', out]);
      return { file: out, duration: await durationOf(out) };
    }
  };
}

export const linePath = (dir, si, li) => path.join(dir, `vo_${String(si).padStart(2, '0')}_${String(li).padStart(2, '0')}.wav`);
