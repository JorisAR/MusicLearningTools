// Notes made up on the spot: melodies and riffs that fit the chords underneath, and drum beats as notes.
import { groupStarts } from '@engine/song/model.js';
import { SCALES, pitchClass } from '@engine/lib/theory.js';
import { pick, type Rng } from './harmony';
import { drumLine } from './groove';
import { DRUM_PITCH, type ChordSpan } from './compile';
import type { Meter, Note } from './model';

export interface IdeaBar { at: number; len: number; meter: Meter; key: string; scale: string }
export type IdeaKind = 'melody' | 'riff';

/** Bars and chords count from the start of the pattern. */
export function makeLine(kind: IdeaKind, bars: IdeaBar[], chords: Pick<ChordSpan, 'tick' | 'end' | 'chord' | 'scale'>[], range: [number, number], rng: Rng = Math.random): Note[] {
  const out: Note[] = [];
  const [lo, hi] = range;
  const chordAt = (t: number) => chords.find((c) => t >= c.tick && t < c.end);
  const scaleAt = (t: number, b: IdeaBar): Set<number> => {
    const s = chordAt(t)?.scale;
    const [root, id] = s && SCALES[s.scale] ? [s.root, s.scale] : [b.key, b.scale];
    return new Set((SCALES[id] ?? SCALES.major).intervals.map((i: number) => (pitchClass(root) + i) % 12));
  };
  const nearest = (pitch: number, fits: (pc: number) => boolean) => {
    for (let d = 0; d < 12; d++) for (const p of rng() < 0.5 ? [pitch + d, pitch - d] : [pitch - d, pitch + d]) if (p >= lo && p <= hi && fits(((p % 12) + 12) % 12)) return p;
    return pitch;
  };

  // One rhythm idea with a shape, one contrasting idea. Bars go A A' B A'.
  const idea = (m: Meter, len: number) => {
    const grid = kind === 'riff' && rng() < 0.55 ? 120 : 240;
    const dense = kind === 'riff' ? 0.45 + rng() * 0.25 : 0.32 + rng() * 0.3;
    const strong = new Set<number>(groupStarts(m));
    const steps: { at: number; move: number }[] = [];
    for (let at = 0; at < len; at += grid) if (rng() < dense * (strong.has(at) ? 1.35 : at % 240 ? 0.7 : 1)) steps.push({ at, move: pick(kind === 'riff' ? [0, 0, 1, -1, 2, -2, 3, -3, 5] : [0, 1, 1, -1, -1, 2, -2, 3, -4], rng) });
    if (!steps.length) steps.push({ at: 0, move: 0 });
    if (kind === 'riff' && steps[0].at) steps.unshift({ at: 0, move: 0 });
    return { steps, grid };
  };
  const a = idea(bars[0].meter, bars[0].len);
  const b = idea(bars[0].meter, bars[0].len);
  let pitch = Math.round(lo + (hi - lo) * (0.35 + rng() * 0.3));
  const home = pitch;
  bars.forEach((bar, i) => {
    const { steps, grid } = i % 4 === 2 ? b : a;
    const inside = steps.filter((s) => s.at < bar.len);
    if (kind === 'riff') pitch = home;
    inside.forEach((s, k) => {
      const t = bar.at + s.at;
      const chord = chordAt(t)?.chord;
      const tones = new Set<number>((chord?.tones ?? []).map((x: any) => x.pc));
      const scale = scaleAt(t, bar);
      const last = i === bars.length - 1 && k === inside.length - 1;
      const strong = s.at % 480 === 0 || last;
      const root = chord?.rootPc ?? pitchClass(bar.key);
      const aim = Math.max(lo, Math.min(hi, pitch + s.move * 2 - Math.sign(pitch - home) * (Math.abs(pitch - home) > 9 ? 4 : 0)));
      pitch = nearest(aim, (pc) => (kind === 'riff' && k === 0) || last ? pc === root : strong && tones.size ? tones.has(pc) : scale.has(pc));
      const gap = (inside[k + 1]?.at ?? bar.len) - s.at;
      const dur = kind === 'riff' ? Math.min(gap, rng() < 0.3 ? grid * 0.5 : grid) : Math.min(gap, pick([grid, grid * 2, 960], rng));
      out.push({ at: t, dur: Math.max(50, Math.round(dur * 0.94)), pitch, vel: Math.round((strong ? 96 : 80) + rng() * 10) });
    });
  });
  return out;
}

export function makeBeat(bars: IdeaBar[], style: string, seed: number): Note[] {
  return bars.flatMap((b, i) => drumLine(b.meter, style, 1, i, { fills: 0, busy: 2, seed }, () => false).filter((h) => h.voice !== 'crash' || !i).map((h) => ({ at: b.at + h.at, dur: 60, pitch: DRUM_PITCH[h.voice], vel: h.vel })));
}
