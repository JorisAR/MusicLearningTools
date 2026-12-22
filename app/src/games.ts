// The questions and the marking of the games in Train. No sound or screen here, so it can be tested.
import { parseChord } from '@engine/lib/chords.js';
import { pick, type Rng } from './harmony';

export const pickOther = <T,>(list: readonly T[], not?: T, rng: Rng = Math.random): T => pick(list.length > 1 ? list.filter((x) => x !== not) : list, rng);

export const INTERVALS: [name: string, semitones: number][] = [
  ['Minor 2nd', 1], ['Major 2nd', 2], ['Minor 3rd', 3], ['Major 3rd', 4], ['Perfect 4th', 5], ['Tritone', 6],
  ['Perfect 5th', 7], ['Minor 6th', 8], ['Major 6th', 9], ['Minor 7th', 10], ['Major 7th', 11], ['Octave', 12],
];
export const EASY_INTERVALS = [2, 3, 4, 5, 7, 12];

// --- build a chord ---
const ROOTS = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Bb', 'Eb', 'Ab', 'Db', 'F#'];
export function askChord(hard: boolean, not?: string, rng: Rng = Math.random): string {
  const make = () => pick(ROOTS, rng) + pick(hard ? ['m7', '7', 'maj7', 'm7b5', '9', 'm9', '6', 'dim7', '7b9'] : ['', 'm', '', 'm', '7', 'sus4', 'dim'], rng);
  let sym = make();
  while (sym === not) sym = make();
  return sym;
}
export const pcsOf = (sym: string): number[] => [...new Set((parseChord(sym)?.tones ?? []).map((t: { pc: number }) => t.pc))] as number[];

// --- copy a phrase ---
export function askPhrase(length: number, rng: Rng = Math.random): number[] {
  const scale = pick([[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 3, 5, 7, 10]], rng);
  const root = 60 + Math.floor(rng() * 8);
  const note = (i: number) => root + scale[((i % scale.length) + scale.length) % scale.length] + 12 * Math.floor(i / scale.length);
  let at = pick([0, 2, scale.length - 3], rng);
  const out = [note(at)];
  while (out.length < length) {
    const step = pick([-1, 1, -1, 1, -2, 2, 3, -3], rng);
    if (at + step < 0 || note(at + step) > 79) continue;
    out.push(note((at += step)));
  }
  return out;
}
/** Any octave will do, as long as the whole phrase is in it. */
export const samePhrase = (want: number[], got: number[]) => {
  const by = (got[0] ?? 0) - want[0];
  return by % 12 === 0 && got.every((p, i) => p === want[i] + by);
};

// --- name the chords ---
const DEGREES: Record<string, number> = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };
export const MOVES = [
  'I V vi IV', 'I IV V I', 'vi IV I V', 'I vi IV V', 'I vi ii V', 'I IV vi V', 'I iii IV V', 'ii V I vi', 'I ♭VII IV I', 'I IV iv I',
  'i ♭VII ♭VI V', 'i iv v i', 'i ♭VI ♭III ♭VII', 'i iv V i', 'i ♭VI iv V', 'i ♭III ♭VII iv',
];
export function askMove(not?: string, rng: Rng = Math.random) {
  const move = pickOther(MOVES, not, rng);
  // The wrong answers are in the same mode, or the first chord would give it away.
  const minor = (m: string) => m.startsWith('i ');
  const wrong = MOVES.filter((m) => m !== move && minor(m) === minor(move));
  const options = [move];
  while (options.length < 4) options.push(wrong.splice(Math.floor(rng() * wrong.length), 1)[0]);
  for (let i = 3; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [options[i], options[j]] = [options[j], options[i]]; }
  return { move, options, key: Math.floor(rng() * 12) };
}
/** Bass note and a chord close to the one before it, for every chord. */
export function playMove(move: string, key: number): number[][] {
  let last = [60, 64, 67];
  return move.split(' ').map((n) => {
    const flat = n[0] === '♭';
    const name = flat ? n.slice(1) : n;
    const root = key + DEGREES[name.toUpperCase()] - (flat ? 1 : 0);
    const tones = [0, name === name.toLowerCase() ? 3 : 4, 7];
    let best: number[] = [];
    let far = Infinity;
    for (const turn of [0, 1, 2]) for (const oct of [36, 48, 60]) {
      const v = tones.map((t, i) => root + t + oct + (i < turn ? 12 : 0)).sort((a, b) => a - b);
      const d = v.reduce((s, p, i) => s + Math.abs(p - last[i]), 0) + (v[0] < 53 || v[2] > 77 ? 50 : 0);
      if (d < far) (far = d), (best = v);
    }
    last = best;
    return [40 + ((((root - 40) % 12) + 12) % 12), ...best];
  });
}

// --- tap the rhythm ---
/** One bar of four beats, in beats. */
export function askRhythm(hard: boolean, rng: Rng = Math.random): number[] {
  const cells = hard ? [[0, 0.75], [0.5], [0, 0.25, 0.5], [0, 0.5, 0.75], [0.25, 0.75], [0, 0.5], []] : [[0], [0], [0, 0.5], [0, 0.5], [0.5], []];
  for (;;) {
    const hits = [0, 1, 2, 3].flatMap((b) => pick(b ? cells : cells.slice(0, 4), rng).map((x) => b + x));
    if (hits.length >= (hard ? 6 : 4) && !hits.every((x) => Number.isInteger(x))) return hits;
  }
}
export interface Judged { off: (number | null)[]; extra: number; lag: number; ok: boolean }
/** Compare taps with the rhythm, both in seconds. Headphones and screens add a delay that's the same for every tap, so that is taken out first. */
export function judge(want: number[], taps: number[], room = 0.09): Judged {
  const at = (lag: number): Judged => {
    const left = [...taps];
    const off = want.map((w) => {
      let k = -1;
      left.forEach((t, i) => { if (Math.abs(t - lag - w) < Math.abs((left[k] ?? Infinity) - lag - w)) k = i; });
      return k < 0 || Math.abs(left[k] - lag - w) > room ? null : left.splice(k, 1)[0] - lag - w;
    });
    return { off, extra: left.length, lag, ok: !left.length && off.every((x) => x != null) };
  };
  const cost = (j: Judged) => j.off.reduce<number>((s, x) => s + (x == null ? 1 : (x / room) ** 2 * 0.3), 0) + j.extra + Math.abs(j.lag) * 0.2;
  let best = at(0);
  for (let lag = -0.1; lag <= 0.4; lag += 0.005) { const j = at(lag); if (cost(j) < cost(best)) best = j; }
  return best;
}
