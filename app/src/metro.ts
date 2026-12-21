// The metronome model: layers of clicks over a bar. Shared by the standalone metronome and
// the song's click, so polyrhythms work the same in both.
import { groupStarts } from '@engine/song/model.js';
import { getAudio } from '@engine/lib/audio.js';
import { unitLen, type Meter } from './model';

export type Tone = 'click' | 'wood' | 'bell' | 'hat' | 'low';
export const TONES: Record<Tone, string> = { click: 'Click', wood: 'Wood block', bell: 'Cowbell', hat: 'Hi-hat', low: 'Low tom' };

export interface Layer {
  id: string;
  kind: 'main' | 'poly' | 'meter'; // the meter's beats | n hits per bar | accent every n pulses
  n: number;
  tone: Tone;
  volume: number;
  on: boolean;
}
export interface Hit { frac: number; accent: 0 | 1 | 2; layer: number }

/** Accent of each pulse from the grouping: 2 = downbeat, 1 = group start, 0 = other. */
export function accentsOf(m: Meter): (0 | 1 | 2)[] {
  const starts = new Set(groupStarts(m).map((t: number) => t / unitLen(m)));
  return Array.from({ length: m.num }, (_, i) => (i === 0 ? 2 : starts.has(i) ? 1 : 0));
}

/**
 * Every hit in one bar, as fractions of the bar.
 * @param pulse  pulses played before this bar (keeps polymeter cycles running across bars)
 * @param mutes  main-layer pulses the user silenced
 */
export function barHits(m: Meter, pulse: number, layers: Layer[], mutes: number[] = []): Hit[] {
  const out: Hit[] = [];
  const acc = accentsOf(m);
  layers.forEach((l, layer) => {
    if (!l.on) return;
    if (l.kind === 'main') acc.forEach((accent, i) => !mutes.includes(i) && out.push({ frac: i / m.num, accent, layer }));
    else if (l.kind === 'poly') for (let i = 0; i < l.n; i++) out.push({ frac: i / l.n, accent: i ? 1 : 2, layer });
    else for (let i = 0; i < m.num; i++) out.push({ frac: i / m.num, accent: (pulse + i) % l.n === 0 ? 2 : 0, layer });
  });
  return out.sort((a, b) => a.frac - b.frac);
}

const VOICES: Record<Tone, [freq: number, type: OscillatorType, decay: number]> = {
  click: [1000, 'sine', 0.05], wood: [620, 'triangle', 0.06], bell: [560, 'square', 0.12], hat: [6000, 'square', 0.03], low: [150, 'sine', 0.16],
};

export function playTick(tone: Tone, accent: number, volume: number, time: number, dest: AudioNode) {
  const { ctx } = getAudio();
  const [f, type, decay] = VOICES[tone];
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = f * [0.84, 1.1, 1.5][accent];
  const g = ctx.createGain();
  g.gain.setValueAtTime([0.32, 0.6, 1][accent] * volume * (type === 'square' ? 0.35 : 1) + 0.001, time);
  g.gain.exponentialRampToValueAtTime(0.0008, time + decay);
  osc.connect(g).connect(dest);
  osc.start(time);
  osc.stop(time + decay + 0.02);
}
