// What real players can do: which notes an instrument has and how many at once, where a chord lies on
// the strings, and how a band sits around the beat. compile.ts keeps every generated part within this.
import { mod12 } from '@engine/lib/theory.js';

/** Sounding range as MIDI notes, and how many notes can sound together. */
interface Range { lo: number; hi: number; voices: number }
const RANGES: Record<string, Range> = {
  piano: { lo: 21, hi: 108, voices: 10 }, epiano: { lo: 28, hi: 100, voices: 10 }, epiano2: { lo: 28, hi: 100, voices: 10 }, wurli: { lo: 33, hi: 96, voices: 10 },
  clav: { lo: 29, hi: 89, voices: 10 }, organ: { lo: 36, hi: 96, voices: 10 }, accordion: { lo: 53, hi: 89, voices: 5 }, vibes: { lo: 53, hi: 89, voices: 4 }, marimba: { lo: 45, hi: 96, voices: 4 },
  nylon: { lo: 40, hi: 83, voices: 6 }, steel: { lo: 40, hi: 84, voices: 6 }, jazzGuitar: { lo: 40, hi: 86, voices: 6 }, cleanGuitar: { lo: 40, hi: 86, voices: 6 },
  muteGuitar: { lo: 40, hi: 86, voices: 6 }, crunchGuitar: { lo: 40, hi: 86, voices: 6 }, driveGuitar: { lo: 40, hi: 86, voices: 6 }, banjo: { lo: 50, hi: 86, voices: 4 },
  bass: { lo: 28, hi: 62, voices: 1 }, fingerBass: { lo: 28, hi: 65, voices: 1 }, slapBass: { lo: 28, hi: 65, voices: 1 }, synthBass: { lo: 24, hi: 72, voices: 1 },
  altoSax: { lo: 49, hi: 81, voices: 1 }, tenorSax: { lo: 44, hi: 76, voices: 1 }, trumpet: { lo: 54, hi: 84, voices: 1 }, flute: { lo: 60, hi: 93, voices: 1 }, clarinet: { lo: 50, hi: 89, voices: 1 },
  harmonica: { lo: 60, hi: 93, voices: 1 }, violin: { lo: 55, hi: 93, voices: 1 }, cello: { lo: 36, hi: 74, voices: 1 }, synthLead: { lo: 36, hi: 96, voices: 1 },
  brass: { lo: 46, hi: 82, voices: 4 }, strings: { lo: 36, hi: 93, voices: 6 }, choir: { lo: 43, hi: 81, voices: 5 }, pad: { lo: 36, hi: 96, voices: 8 },
};
export const rangeOf = (instrument: string): Range => RANGES[instrument] ?? { lo: 21, hi: 108, voices: 10 };

/** The same note in an octave the instrument has. */
export function inRange(pitch: number, { lo, hi }: Range): number {
  if (pitch < lo) return pitch + Math.ceil((lo - pitch) / 12) * 12;
  if (pitch > hi) return pitch - Math.ceil((pitch - hi) / 12) * 12;
  return pitch;
}
/** A chord as this instrument can play it: in range, no more notes than it has, the highest ones first to stay. */
export function playable(pitches: number[], instrument: string): number[] {
  const r = rangeOf(instrument);
  return [...new Set(pitches.map((p) => inRange(p, r)))].sort((a, b) => a - b).slice(-r.voices);
}

const GUITAR = [40, 45, 50, 55, 59, 64];
const BANJO = [50, 55, 59, 62]; // the four long strings
const REACH = 3; // frets between the first and the last finger; one more higher up, where they are closer together
/** Where these notes can be played together, one on each string, or null if no hand can. */
const spots = new Map<string, { s: number; f: number }[] | null>();
export function onStrings(pitches: number[]): { s: number; f: number }[] | null {
  const key = String(pitches);
  if (!spots.has(key)) spots.set(key, search(pitches));
  return spots.get(key)!;
}
function search(pitches: number[], strings = GUITAR, top = 19): { s: number; f: number }[] | null {
  let best: { s: number; f: number }[] | null = null;
  let cost = Infinity;
  const at: { s: number; f: number }[] = [];
  const walk = (i: number, from: number) => {
    if (i === pitches.length) {
      const down = at.filter((x) => x.f).map((x) => x.f);
      const lo = down.length ? Math.min(...down) : 0;
      const hi = down.length ? Math.max(...down) : 0;
      if (hi - lo > REACH + (lo >= 7 ? 1 : 0)) return; // open strings need no finger
      const c = lo * 0.5 + (hi - lo) + (at.some((x) => !x.f) && hi > 5 ? 3 : 0) + (at[at.length - 1].s - at[0].s + 1 - at.length) * 2;
      if (c < cost) (cost = c), (best = at.map((x) => ({ ...x })));
      return;
    }
    for (let s = from; s <= strings.length - (pitches.length - i); s++) {
      const f = pitches[i] - strings[s];
      if (f < 0 || f > top) continue;
      at.push({ s, f });
      walk(i + 1, s + 1);
      at.pop();
    }
  };
  walk(0, 0);
  return best;
}

/** A chord on a banjo, near where the hand was: every chord tone that matters, one note per string. */
export function banjoGrip(chord: any, last: number[]): number[] {
  const must = chord.tones.filter((t: any) => t.role === 'essential').map((t: any) => t.pc).slice(0, 4);
  const all = new Set(chord.tones.map((t: any) => t.pc));
  let best: number[] = [];
  let cost = Infinity;
  for (let base = 0; base <= 10; base++) {
    const each = BANJO.map((open) => [0, 1, 2, 3].map((k) => open + base + k).concat(base > 0 && base < 4 ? [open] : []).filter((p) => all.has(p % 12)).concat(-1)); // -1: leave the string out, if there is no other way
    for (const a of each[0]) for (const b of each[1]) for (const c of each[2]) for (const d of each[3]) {
      const v = [a, b, c, d].filter((p) => p > 0);
      if (v.length < 2 || v.some((p, i) => i && p <= v[i - 1])) continue;
      const have = new Set(v.map((p) => p % 12));
      const n = must.filter((pc: number) => !have.has(pc)).length * 20 - have.size * 2 + base * 0.6 + v.reduce((x, p, i) => x + Math.abs(p - (last[i] ?? p)), 0) * 0.4;
      if (n + (4 - v.length) * 50 < cost) (cost = n + (4 - v.length) * 50), (best = v);
    }
  }
  return best;
}

/** One note for an instrument that plays one at a time: a third or seventh if it can, close to the note before. */
export function guideNote(chord: any, last: number | null, instrument: string): number {
  const r = rangeOf(instrument);
  const mid = (r.lo + r.hi) / 2;
  const from = last ?? mid;
  let best = inRange(chord.rootPc + 60, r);
  let cost = Infinity;
  for (const t of chord.tones) {
    const dull = /^b?b?[37]$/.test(t.token) ? 0 : /9|6|4|11|13/.test(t.token) ? 1.2 : /5/.test(t.token) ? 2 : 3;
    for (let p = Math.ceil(r.lo) + 2; p <= r.hi - 4; p++) {
      if (mod12(p) !== t.pc) continue;
      const c = Math.abs(p - from) * 0.8 + Math.abs(p - mid) * 0.12 + dull;
      if (c < cost) (cost = c), (best = p);
    }
  }
  return best;
}
/** The chord going up from the middle of a one-note instrument, for broken chords. */
export function guideArp(chord: any, instrument: string): number[] {
  const r = rangeOf(instrument);
  const from = Math.max(r.lo, Math.round((r.lo + r.hi) / 2) - 9);
  return chord.tones.map((t: any) => from + mod12(t.pc - from)).sort((a: number, b: number) => a - b).slice(0, 5);
}

/**
 * How a player gets from one long note to the next: a few notes of the scale, by step, that end next to where it's going.
 * `luck` gives 0 to 1. Empty: just hold the note and breathe.
 */
export function leadIn(from: number, to: number, scale: Set<number>, count: number, luck: (salt: number) => number, instrument: string): number[] {
  const r = rangeOf(instrument);
  const steps = (start: number, dir: 1 | -1, n: number) => { const l: number[] = []; for (let p = start + dir; l.length < n && Math.abs(p - start) < 12; p += dir) if (scale.has(mod12(p))) l.push(p); return l; };
  const dir = to > from ? -1 : to < from ? 1 : luck(1) < 0.6 ? 1 : -1; // the side of the goal we come from
  const near = steps(to, dir, count).reverse(); // ends one step from the goal
  const between = near.filter((p) => (p - from) * dir < 0);
  let line = near;
  if (between.length < near.length) { // too close to walk: go past the goal and turn back to it
    const [past] = steps(to, dir === 1 ? -1 : 1, 1);
    const [side] = steps(to, dir, 1);
    line = count === 1 ? [past] : count === 2 ? [side, past] : [past, to, side];
  }
  line = line.filter((p, i) => p != null && p !== (i ? line[i - 1] : from));
  return line.length && line[line.length - 1] !== to && line.every((p) => p >= r.lo && p <= r.hi) ? line : [];
}

// --- timing ---------------------------------------------------------------------------------------------

/** How far behind the first player everyone is, in milliseconds at 120 bpm, and how much each hit wanders. */
export interface Pocket { label: string; kick: number; snare: number; hat: number; bass: number; chords: number; loose: number }
export const POCKETS: Record<string, Pocket> = {
  grid: { label: 'On the grid', kick: 0, snare: 0, hat: 0, bass: 0, chords: 0, loose: 0 },
  tight: { label: 'Tight', kick: 2, snare: 4, hat: 2, bass: 4, chords: 5, loose: 4 },
  push: { label: 'Pushing ahead', kick: 6, snare: 7, hat: 0, bass: 3, chords: 3, loose: 5 },
  loose: { label: 'Loose', kick: 5, snare: 8, hat: 2, bass: 6, chords: 11, loose: 9 },
  laid: { label: 'Laid back', kick: 3, snare: 15, hat: 5, bass: 11, chords: 14, loose: 7 },
  drag: { label: 'Dragging', kick: 2, snare: 24, hat: 9, bass: 19, chords: 22, loose: 10 },
};
const FEELS: Record<string, string> = {
  blues: 'loose', slow: 'laid', minorslow: 'laid', bluesrock: 'tight', rock: 'tight', punk: 'push', indie: 'push', anthem: 'laid', six8: 'laid', southern: 'loose',
  pop: 'tight', synthpop: 'grid', dance: 'grid', slowdance: 'laid', funk: 'tight', nola: 'loose', slowjam: 'laid', afrobeat: 'loose', soul: 'laid', neosoul: 'drag', motor: 'tight',
  jazz: 'loose', ballad: 'laid', latin: 'loose', salsa: 'push', samba: 'push', reggae: 'laid', ska: 'push', country: 'loose', bluegrass: 'push', jfusion: 'tight', openroad: 'loose', openwaltz: 'loose',
  fusion: 'tight', hiphop: 'laid', lofi: 'drag', jazzhop: 'drag', trap: 'grid', electronic: 'grid', downtempo: 'laid', open: 'loose',
};
export const pocketFor = (genre: string, feel: string): string => FEELS[feel] ?? FEELS[genre] ?? 'tight';
