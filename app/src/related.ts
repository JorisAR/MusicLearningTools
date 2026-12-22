// Neighbors of a chord or scale: relative, parallel, same notes, and what a saxophone reads.
import { KEYS, SCALES, mod12, pitchClass } from '@engine/lib/theory.js';
import { chordOf } from './compile';
import { easyKey } from './harmony';

export interface ScaleRef { root: string; id: string }
const third = (id: string): 'major' | 'minor' | null => { const i: number[] = SCALES[id].intervals; return i.includes(4) ? 'major' : i.includes(3) ? 'minor' : null; };
/** The usual name for a pitch class: C#m but Db major. */
const named = (pc: number, id: string) => easyKey(KEYS[mod12(pc)], third(id) === 'minor' ? 'minor' : 'major');

export const moveScale = (s: ScaleRef, by: number): ScaleRef => (mod12(by) === 0 ? s : { root: named(pitchClass(s.root) + by, s.id), id: s.id });

/** Every scale with exactly the same notes. */
export function sameNotes(s: ScaleRef): ScaleRef[] {
  const root = pitchClass(s.root);
  const pcs = (r: number, id: string) => new Set<number>(SCALES[id].intervals.map((i: number) => mod12(r + i)));
  const mine = pcs(root, s.id);
  return (SCALES[s.id].intervals as number[]).flatMap((i) => Object.keys(SCALES).flatMap((id) => {
    const r = mod12(root + i);
    const other = pcs(r, id);
    return (r !== root || id !== s.id) && other.size === mine.size && [...other].every((x) => mine.has(x)) ? [{ root: named(r, id), id }] : [];
  }));
}
export function relatedScales(s: ScaleRef): { label: string; to: ScaleRef }[] {
  const side = third(s.id);
  const plain = ['major', 'minor', 'majorPentatonic', 'minorPentatonic'];
  const out: { label: string; to: ScaleRef }[] = [];
  const rel = sameNotes(s).find((x) => plain.includes(x.id) && third(x.id) !== side);
  // Harmonic and melodic minor belong to the same relative major as natural minor.
  const relative = rel ?? (/^(harmonic|melodic)Minor$/.test(s.id) ? { root: named(pitchClass(s.root) + 3, 'major'), id: 'major' } : s.id === 'blues' ? { root: named(pitchClass(s.root) + 3, 'major'), id: 'majorPentatonic' } : null);
  if (relative) out.push({ label: `Relative ${third(relative.id)}`, to: relative });
  if (side) {
    const id = /Pentatonic|blues/.test(s.id) ? (side === 'major' ? 'minorPentatonic' : 'majorPentatonic') : side === 'major' ? 'minor' : 'major';
    out.push({ label: `Parallel ${third(id)}`, to: { root: named(pitchClass(s.root), id), id } });
  }
  return out;
}

const split = (sym: string) => /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(sym.trim());
const minorish = (q: string) => /^m(?!aj)/.test(q);
const chordName = (pc: number, q: string) => easyKey(KEYS[mod12(pc)], minorish(q) || /^dim/.test(q) ? 'minor' : 'major') + q;
export function moveChord(sym: string, by: number): string {
  const m = split(sym);
  if (!m || mod12(by) === 0) return sym;
  const root = chordName(pitchClass(m[1]) + by, m[2]);
  return m[3] ? `${root}/${KEYS[mod12(pitchClass(m[3]) + by)]}` : root;
}
const PAIRS: [major: string, minor: string][] = [['', 'm'], ['maj7', 'm7'], ['maj9', 'm9'], ['6', 'm6'], ['add9', 'm(add9)']];
export function relatedChords(sym: string): { label: string; to: string }[] {
  const m = split(sym);
  if (!m) return [];
  const pc = pitchClass(m[1]);
  const out: { label: string; to: string }[] = [];
  const minor = PAIRS.find((p) => p[1] === m[2]);
  const major = PAIRS.find((p) => p[0] === m[2]);
  const dominant = /^(7|9|13)/.test(m[2]) && !/sus/.test(m[2]);
  if (minor) out.push({ label: 'Relative major', to: chordName(pc + 3, minor[0]) }, { label: 'Parallel major', to: chordName(pc, minor[0]) });
  else if (major) out.push({ label: 'Relative minor', to: chordName(pc - 3, major[1]) }, { label: 'Parallel minor', to: chordName(pc, major[1]) });
  if (dominant) out.push({ label: 'Tritone substitute', to: chordName(pc + 6, '7') }, { label: 'Leads to', to: chordName(pc + 5, /b9|#9|alt/.test(m[2]) ? 'm7' : 'maj7') }, { label: 'ii before it', to: chordName(pc + 7, /b9|#9|alt/.test(m[2]) ? 'm7b5' : 'm7') });
  return out;
}
const ROMAN = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii'];
/** Major keys that contain every note of a chord, and the chord's place in each. */
export function keysWith(sym: string): { key: string; degree: string }[] {
  const chord = chordOf(sym);
  if (!chord) return [];
  const major: number[] = SCALES.major.intervals;
  return (KEYS as string[]).flatMap((key) => {
    const k = pitchClass(key);
    const at = major.indexOf(mod12(chord.rootPc - k));
    return at >= 0 && chord.tones.every((t: any) => major.includes(mod12(t.pc - k))) ? [{ key, degree: ROMAN[at] }] : [];
  });
}

/** The notes that make a chord sound like itself: its 3rd and 7th (or 6th), else its 3rd and root. */
export function targets(sym: string): { pc: number; token: string }[] {
  const ch = chordOf(sym);
  if (!ch) return [];
  const tones: { pc: number; token: string }[] = ch.tones;
  const guide = tones.filter((t) => /^[b#]?3$|^(b|bb)?7$|^6$|^4$/.test(t.token));
  const sevenish = guide.some((t) => /7|6/.test(t.token));
  if (!guide.length) return tones; // a power chord
  return sevenish ? guide : [...guide, ...tones.filter((t) => t.token === '1')];
}
