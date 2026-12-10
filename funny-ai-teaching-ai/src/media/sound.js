import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from './exec.js';

// Original sound effects and music, synthesized from math with FFmpeg. No samples, no third-party audio.

const SFX = {
  whoosh: ['anoisesrc=d=0.5:c=pink:a=0.6', 'bandpass=f=1800:w=1200,afade=t=in:d=0.22,afade=t=out:st=0.22:d=0.28'],
  pop: ['aevalsrc=0.7*sin(2*PI*(900-500*t)*t)*exp(-30*t):d=0.15', ''],
  ding: ['aevalsrc=0.45*(sin(2*PI*1318*t)+0.5*sin(2*PI*2637*t))*exp(-5*t):d=0.9', ''],
  buzz: ['aevalsrc=0.25*sgn(sin(2*PI*110*t)):d=0.35', 'lowpass=f=1500,afade=t=out:st=0.25:d=0.1'],
  glitch: ['aevalsrc=0.25*sgn(sin(2*PI*(300+900*mod(floor(t*30)\\,3))*t)):d=0.32', 'lowpass=f=4000,afade=t=out:st=0.25:d=0.07'],
  boing: ['aevalsrc=0.6*sin(2*PI*(160+120*exp(-4*t))*t+4*sin(2*PI*14*t))*exp(-3.5*t):d=0.7', ''],
  tick: ['aevalsrc=0.5*sin(2*PI*2200*t)*exp(-120*t):d=0.05', '']
};

const MOODS = {
  playful: { bpm: 112, roots: [261.63, 196.0, 220.0, 174.61] },
  curious: { bpm: 96, roots: [220.0, 174.61, 261.63, 196.0] },
  upbeat: { bpm: 124, roots: [293.66, 246.94, 196.0, 220.0] },
  chill: { bpm: 84, roots: [174.61, 220.0, 196.0, 164.81] },
  dramatic: { bpm: 90, roots: [146.83, 174.61, 130.81, 164.81] }
};

export async function sfxFile(dir, name) {
  if (!SFX[name]) return null;
  const out = path.join(dir, `sfx_${name}.wav`);
  if (fs.existsSync(out)) return out;
  const [src, filt] = SFX[name];
  await ffmpeg(['-f', 'lavfi', '-i', src, ...(filt ? ['-af', filt] : []), '-ar', '48000', '-ac', '1', out]);
  return out;
}

/** A 16-bar loop: soft chord pad plus a plucked arpeggio, in the mood's tempo and key. */
export async function musicLoop(dir, mood = 'playful') {
  const m = MOODS[mood] || MOODS.playful;
  const out = path.join(dir, `music_${mood}.wav`);
  if (fs.existsSync(out)) return out;
  const bar = (60 / m.bpm) * 4;
  const len = bar * 8;
  const root = `if(lt(mod(t\\,${4 * bar})\\,${bar})\\,${m.roots[0]}\\,if(lt(mod(t\\,${4 * bar})\\,${2 * bar})\\,${m.roots[1]}\\,if(lt(mod(t\\,${4 * bar})\\,${3 * bar})\\,${m.roots[2]}\\,${m.roots[3]})))`;
  const beat = 60 / m.bpm / 2;
  const pad = `0.10*(sin(2*PI*${root}*t)+0.8*sin(2*PI*${root}*1.2599*t)+0.7*sin(2*PI*${root}*1.4983*t))*(0.8+0.2*sin(2*PI*0.25*t))`;
  const arpStep = `mod(floor(t/${beat})\\,4)`;
  const arpMul = `if(eq(${arpStep}\\,0)\\,2\\,if(eq(${arpStep}\\,1)\\,2.5198\\,if(eq(${arpStep}\\,2)\\,2.9966\\,4)))`;
  const arp = `0.12*sin(2*PI*${root}*${arpMul}*t)*exp(-7*mod(t\\,${beat}))`;
  const kick = `0.35*sin(2*PI*(55+60*exp(-30*mod(t\\,${beat * 2})))*mod(t\\,${beat * 2}))*exp(-9*mod(t\\,${beat * 2}))`;
  await ffmpeg(['-f', 'lavfi', '-i', `aevalsrc=${pad}+${arp}+${kick}:s=48000:d=${len.toFixed(3)}`,
    '-af', 'lowpass=f=6000,volume=0.9', '-ac', '2', out], { timeoutMs: 120_000 });
  return out;
}

export const SFX_NAMES = Object.keys(SFX);
export const MOOD_NAMES = Object.keys(MOODS);
