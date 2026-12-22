// Chord progressions: a list of common ones, and new ones written by following where chords tend to go.
import { realize } from '@engine/lib/chords.js';
import { SCALES, pitchClass, spellScale } from '@engine/lib/theory.js';

export type Rng = () => number;
/** How rich the chords are: plain triads, added notes, sevenths, ninths, jazz (with extra dominants), or all dominant. */
export type Color = 'triad' | 'add' | 'seventh' | 'ninth' | 'jazz' | 'dom';

export const pick = <T,>(list: readonly T[], rng: Rng = Math.random): T => list[Math.floor(rng() * list.length)];
/** A new seed for a pattern. Never 0, which is a style's plain version. */
export const newSeed = (rng: Rng = Math.random) => 1 + Math.floor(rng() * 99999);

export interface Progression { id: string; label: string; scale: string; bars: string }
const P = (id: string, label: string, scale: string, bars: string): Progression => ({ id, label, scale, bars });
/** Bars split by |, as scale degrees with a chord quality. */
export const PROGRESSIONS: Progression[] = [
  P('blues', '12-bar blues', 'mixolydian', 'I:7|IV:7|I:7|I:7|IV:7|IV:7|I:7|I:7|V:7|IV:7|I:7|V:7'),
  P('quickblues', '12-bar blues, slow start', 'mixolydian', 'I:7|I:7|I:7|I:7|IV:9|IV:9|I:7|I:7|V:9|IV:9|I:7 IV:7|I:7 V:7'),
  P('eightbar', '8-bar blues', 'mixolydian', 'I:7|V:7|IV:7|IV:7|I:7|V:7|I:7 IV:7|I:7 V:7'),
  P('minorblues', 'Minor blues', 'minor', 'i:m7|iv:m7|i:m7|i:m7|iv:m7|iv:m7|i:m7|i:m7|bVI:7|V:7#9|i:m7|V:7#9'),
  P('thrill', 'Minor blues with a major seventh', 'minor', 'i:m7|i:m7|i:m7|i:m7|iv:m7|iv:m7|i:m7|i:m7|bVI:maj7|V:7|i:m7|i:m7'),
  P('jazzblues', 'Jazz blues', 'mixolydian', 'I:7|IV:7|I:7|v:m7 I:7|IV:7|#iv:dim7|I:7|VI:7b9|ii:m7|V:7|I:7 VI:7|ii:m7 V:7'),
  P('stormy', 'Blues with walking chords', 'mixolydian', 'I:9|IV:9|I:9|I:9|IV:9|IV:9|I:7 ii:m7|iii:m7 biii:m7|ii:m7|V:9|I:9 IV:9|I:9 V:7#9'),
  P('bluesriff', 'Riff blues, I and IV', 'mixolydian', 'I:7|I:7|IV:7|I:7'),
  P('funkblues', 'Funky ninths', 'mixolydian', 'I:9|I:9|IV:9|I:9'),
  P('251', 'ii–V–I', 'major', 'ii:m9|V:13|I:maj9|I:maj9'),
  P('minor251', 'Minor ii–V–i', 'minor', 'ii:m7b5|V:7b9|i:m9|i:m9'),
  P('iiVs', 'ii–V chain down by whole steps', 'major', 'iii:m7|VI:7|ii:m7|V:7|i:m7|IV:7|bVII:maj7|V:7'),
  P('turnaround', 'I–VI–ii–V turnaround', 'major', 'I:maj7|VI:7|ii:m7|V:7'),
  P('minorturn', 'Minor turnaround', 'minor', 'i:m6|bVI:7|ii:m7b5|V:7'),
  P('circle', 'Circle of fifths', 'major', 'ii:m7|V:7|I:maj7|IV:maj7|vii:m7b5|III:7|vi:m7|vi:m7'),
  P('autumn', 'Circle of fifths from minor', 'minor', 'iv:m7|bVII:7|bIII:maj7|bVI:maj7|ii:m7b5|V:7b9|i:m7|i:m7'),
  P('rhythm', 'Rhythm changes, first eight bars', 'major', 'I:maj7 vi:m7|ii:m7 V:7|iii:m7 VI:7|ii:m7 V:7|I:maj7 I:7|IV:7 #iv:dim7|I:maj7 V:7|I:6'),
  P('ladybird', 'Major with a borrowed ii–V', 'major', 'I:maj7|I:maj7|iv:m7|bVII:7|I:maj7|I:maj7|bvii:m7|bIII:7|bVI:maj7|bVI:maj7|vi:m7|II:7|ii:m7|V:7|I:maj7 bIII:maj7|bVI:maj7 bII:maj7'),
  P('giant', 'Major thirds apart', 'major', 'I:maj7 bIII:7|bVI:maj7 VII:7|III:maj7|ii:m7 V:7'),
  P('ipanema', 'Bossa with a half-step slide', 'major', 'I:maj7|I:maj7|II:7|II:7|ii:m7|bII:7|I:maj7|bII:7'),
  P('favorite', 'Minor to its relative major', 'minor', 'i:m7|ii:m7|i:m7|ii:m7|bVI:maj7|bVI:maj7|bVII:7|bIII:maj7'),
  P('sixes', 'Swing sixths', 'major', 'I:6|I:6|VI:7|VI:7|II:7|II:7|V:7|V:7'),
  P('one', 'One minor chord', 'dorian', 'i:m7'),
  P('one7', 'One dominant chord', 'mixolydian', 'I:9'),
  P('two', 'Two minor chords, i–v', 'minor', 'i:m7|i:m7|v:m7|v:m7'),
  P('dorian', 'Dorian vamp, i–IV', 'dorian', 'i:m7|IV:7'),
  P('dorianup', 'Dorian climb', 'dorian', 'i:m9|ii:m7|bIII:maj7|IV:9'),
  P('sunny', 'IV–V–iii–vi with ninths', 'major', 'IV:maj9|V:9sus4|iii:m7|vi:m9'),
  P('citynight', 'IV–III–vi–I, city lights', 'major', 'IV:maj7|III:7|vi:m7|v:m7 I:9'),
  P('liftoff', 'Major sevenths, up in thirds', 'major', 'I:maj9|I:maj9|bIII:maj9|bIII:maj9|bVI:maj9|bVI:maj9|bVII:9sus4|V:9sus4'),
  P('horizon', 'Wide open, with a borrowed bVII', 'major', 'I:maj7|I:maj7|bVII:maj7|bVII:maj7|IV:maj7|IV:maj7|ii:m7|V:9sus4'),
  P('pedal', 'Chords over one bass note', 'major', 'I:add9|II/I|IV/I|I:add9'),
  P('homestretch', 'Home stretch, bVI–bVII–I', 'major', 'I|I|IV|V|bVI|bVII|I|V'),
  P('climbing', 'Climbing from IV to vi', 'major', 'IV:maj7|#iv:m7b5|I/V|III:7|vi:m7|II:9|ii:m7|V:9sus4'),
  P('chase', 'Minor chase, i–VI–VII–v', 'minor', 'i:m9|bVI:maj7|bVII:9sus4|v:m7'),
  P('nightdrive', 'Minor, turning to its relative major', 'minor', 'i:m9|i:m9|iv:m9|bVII:13|bIII:maj9|bVI:maj7|ii:m7b5|V:7#9'),
  P('halfup', 'Up a half step and back', 'mixolydian', 'I:9|I:9|bII:9|I:9'),
  P('modal', 'Modal, up a half step and back', 'dorian', 'i:m7|i:m7|i:m7|i:m7|i:m7|i:m7|i:m7|i:m7|bii:m7|bii:m7|bii:m7|bii:m7|i:m7|i:m7|i:m7|i:m7'),
  P('maiden', 'Suspended, stepping around', 'dorian', 'I:9sus4|I:9sus4|bIII:9sus4|bIII:9sus4|bVII:9sus4|bVII:9sus4|I:9sus4|I:9sus4'),
  P('lydian', 'Lydian, I–II', 'lydian', 'I:maj7|II/I'),
  P('phrygian', 'Phrygian, i–bII', 'phrygian', 'i:m7|bII:maj7'),
  P('phrygianrock', 'Phrygian riff', 'phrygian', 'i:m|bII|i:m|bIII'),
  P('spanish', 'Spanish steps', 'phrygianDominant', 'I|bII|bIII|bII'),
  P('andalusian', 'Andalusian, i–VII–VI–V', 'harmonicMinor', 'i:m|bVII|bVI|V:7'),
  P('neosoul', 'IV–iii–vi–V', 'major', 'IV:maj9|iii:m7|vi:m9|V:9sus4'),
  P('chrommed', 'Sliding down to ii', 'major', 'I:maj9|iii:m7 biii:m7|ii:m9|V:13'),
  P('gtr251', 'ii–V–I–vi', 'major', 'ii:m9|V:13|I:maj9|vi:m7'),
  P('gospel', 'Gospel climb', 'major', 'I|I/III|IV:maj7|#iv:dim7|I/V|VI:7|ii:m7|V:9sus4'),
  P('descend', 'Falling bass', 'major', 'I|V/VII|vi:m|I/V|IV|I/III|ii:m7|V'),
  P('soul4', 'I–IV soul', 'major', 'I|I|IV|V'),
  P('disco4', 'iv–VII–III–i', 'minor', 'iv:m7|bVII:9|bIII:maj7|i:m7'),
  P('pop', 'I–V–vi–IV', 'major', 'I|V|vi:m|IV'),
  P('sixfour', 'vi–IV–I–V', 'major', 'vi:m|IV|I|V'),
  P('royal', 'IV–V–iii–vi', 'major', 'IV:maj7|V|iii:m7|vi:m7'),
  P('four4', 'I–IV–vi–V', 'major', 'I|IV|vi:m|V'),
  P('fifties', 'I–vi–IV–V', 'major', 'I|vi:m|IV|V'),
  P('one45', 'I–IV–V', 'major', 'I|IV|V|I'),
  P('canon', 'Eight-chord canon', 'major', 'I|V|vi:m|iii:m|IV|I|IV|V'),
  P('minorfour', 'With a minor iv', 'major', 'I|iii:m|IV|iv:m'),
  P('dreamy', 'Major sevenths, I–IV', 'major', 'I:maj7|I:maj7|IV:maj7|IV:maj7'),
  P('folk', 'Folk eight', 'major', 'I|I|IV|I|I|vi:m|V|V'),
  P('countryturn', 'Country, with a II', 'major', 'I|I|IV|IV|II:7|V:7|I|V:7'),
  P('minorpop', 'i–VI–III–VII', 'minor', 'i:m|bVI|bIII|bVII'),
  P('minorfour2', 'i–iv', 'minor', 'i:m7|i:m7|iv:m7|iv:m7'),
  P('minorrock', 'i–VII–VI–VII', 'minor', 'i:m|bVII|bVI|bVII'),
  P('epic', 'i–III–VII–IV', 'dorian', 'i:m|bIII|bVII|IV'),
  P('powerfour', 'i–III–iv–VI', 'minor', 'i:m|bIII|iv:m|bVI'),
  P('mixo', 'I–VII–IV–I', 'mixolydian', 'I|bVII|IV|I'),
];

/** Name chord roots the way the key spells them: C#7 in A major, not Db7. Roots outside the scale stay as they are. */
export function respell(chords: string, key: { key: string; scale: string }): string {
  if (!SCALES[key.scale]) return chords;
  const names: Map<number, { name: string }> = spellScale(key.key, key.scale);
  const fix = (n: string) => { const x = names.get(pitchClass(n))?.name; return x && x.length < 3 ? x : n; };
  return chords.replace(/(^|[\s|/])([A-G][#b]?)/g, (_, before, root) => before + fix(root));
}
/** Minor keys with too many flats read better in sharps. */
export const easyKey = (key: string, scale: string) => {
  const minor = /minor|dorian|phrygian|blues/i.test(scale) && scale !== 'phrygianDominant';
  return minor ? key.replace('Ab', 'G#').replace('Db', 'C#') : key.replace('G#', 'Ab').replace('C#', 'Db');
};
const text = (bars: string[], key: string, scale: string) => respell(bars.map((b) => realize({ romans: b.split(' ') }, key).join(' ')).join(' | '), { key, scale });
export const progressionText = (pr: Progression, key: string): string => text(pr.bars.split('|'), key, pr.scale);

// --- writing new ones ------------------------------------------------------------------------------

type Kind = 'maj' | 'dom' | 'min' | 'half';
const QUALITY: Record<Kind, Record<Color, string[]>> = {
  maj: { triad: [''], add: ['', 'add9', 'maj7', 'sus2'], seventh: ['maj7'], ninth: ['maj9', 'maj7'], jazz: ['maj7', 'maj9', '6/9'], dom: ['7', '9'] },
  dom: { triad: [''], add: ['', 'sus4', '7'], seventh: ['7'], ninth: ['9', '13', '9sus4'], jazz: ['7', '9', '13', '7b9'], dom: ['7', '9'] },
  min: { triad: ['m'], add: ['m', 'm7'], seventh: ['m7'], ninth: ['m9', 'm7', 'm11'], jazz: ['m7', 'm9'], dom: ['m7'] },
  half: { triad: ['dim'], add: ['m7b5'], seventh: ['m7b5'], ninth: ['m7b5'], jazz: ['m7b5'], dom: ['m7b5'] },
};
// Degree → what kind of chord it is, and where it tends to go (with how often). The first is home.
type Moves = Record<string, [Kind, string]>;
const MINOR: Moves = {
  i: ['min', 'bVI3 iv3 bVII3 bIII1.5 v1 iiø1'], iv: ['min', 'V2 i2 bVII2 bVI1'], bVI: ['maj', 'bVII3 iv1 V1.5 bIII1.5'], bVII: ['dom', 'i3 bIII2 bVI1.5'],
  bIII: ['maj', 'bVII2 bVI2 iv1.5'], V: ['dom', 'i5 bVI1'], v: ['min', 'i2 bVI2 iv1'], iiø: ['half', 'V5'],
};
const MODES: Record<string, Moves> = {
  major: {
    I: ['maj', 'IV3 vi3 V3 ii2 iii1 bVII.5'], ii: ['min', 'V5 IV1'], iii: ['min', 'vi4 IV3 ii1'], IV: ['maj', 'V3 I3 ii1 iv.7'], V: ['dom', 'I4 vi2 IV1.5'],
    vi: ['min', 'ii3 IV3 V1.5 iii.7'], iv: ['min', 'I3 V1 bVII1'], bVII: ['dom', 'IV2 I3'],
  },
  minor: MINOR,
  harmonicMinor: { ...MINOR, i: ['min', 'iv3 bVI3 V3 iiø2'], bVII: ['dom', 'bVI2 i1'] },
  dorian: { i: ['min', 'IV4 ii2 bVII2 bIII1.5 v1'], IV: ['dom', 'i4 bVII1.5 ii1'], ii: ['min', 'i2 bIII2 v1'], bVII: ['maj', 'i3 IV2'], bIII: ['maj', 'IV2 bVII2 ii1'], v: ['min', 'i2 IV2'] },
  mixolydian: { I: ['dom', 'bVII3 IV3 v1.5 ii1'], bVII: ['maj', 'IV3 I2'], IV: ['maj', 'I3 bVII2 v.7'], v: ['min', 'I2 IV2 bVII1'], ii: ['min', 'IV1 v1 bVII1'] },
  lydian: { I: ['maj', 'II4 vii1.5 V1.5 iii1 vi1'], II: ['maj', 'I4 vii1 iii1'], V: ['maj', 'II2 I2'], vii: ['min', 'iii2 II2 I1'], iii: ['min', 'II2 I1 vi1'], vi: ['min', 'II2 I1 V1'] },
  phrygian: { i: ['min', 'bII4 bvii2 bIII1.5 bVI1'], bII: ['maj', 'i4 bIII2'], bIII: ['maj', 'bII3 bvii1'], bvii: ['min', 'i2 bVI1'], bVI: ['maj', 'bII1 bvii1'] },
  phrygianDominant: { I: ['dom', 'bII4 iv2 bvii1'], bII: ['maj', 'I4 bIII2'], bIII: ['maj', 'bII3'], iv: ['min', 'I2 bII2 bIII1'], bvii: ['min', 'I1 bVI1'], bVI: ['maj', 'bII1 bvii1'] },
};
const BLUESY: Moves = { I: ['dom', 'IV4 V2 vi.7 bVII1'], IV: ['dom', 'I4 V2 bVII1'], V: ['dom', 'IV2 I3'], bVII: ['dom', 'IV2 I2'], vi: ['min', 'II1 IV1'], II: ['dom', 'V3 IV1'] };
/** Dominants that lead into another chord, for jazzier colors. */
const INTO: Record<string, string> = { ii: 'VI', vi: 'III', V: 'II', iv: 'I', IV: 'I', bVI: 'bIII' };

const exits = (moves: Moves, d: string): [string, number][] => (moves[d]?.[1] ?? '').split(' ').filter(Boolean).map((x) => { const m = /^(.*?[ivIVø])([\d.]+)$/.exec(x)!; return [m[1], +m[2]]; });
function step(moves: Moves, from: string, rng: Rng): string {
  const list = exits(moves, from);
  let r = rng() * list.reduce((n, x) => n + x[1], 0);
  for (const [d, w] of list) if ((r -= w) <= 0) return d;
  return list[0][0];
}

/** Write a progression of 4 or 8 bars that leads back into its own start. */
export function makeChords(o: { key: string; scale: string; color: Color; bars?: number; away?: boolean }, rng: Rng = Math.random): string {
  const moves = o.color === 'dom' && o.scale === 'mixolydian' ? BLUESY : MODES[o.scale] ?? (/minor|dorian|blues/i.test(o.scale) ? MINOR : MODES.major);
  const home = Object.keys(moves)[0];
  const size = o.bars ?? (rng() < 0.6 ? 4 : 8);
  let line: string[] = [];
  for (let tries = 0; tries < 60; tries++) {
    // Usually from home. A second section (`away`) starts somewhere else.
    let d = o.away || rng() < 0.18 ? step(moves, home, rng) : home;
    if (size % 2 === 0 && size <= 8 && rng() < 0.16) { // two chords, back and forth
      const other = step(moves, d, rng);
      line = Array.from({ length: size }, (_, i) => (i < size / 2 ? d : other));
      break;
    }
    line = [d];
    while (line.length < size) {
      const slow = line.length % 2 === 1 && rng() < (size > 4 ? 0.22 : 0.08);
      if (!slow) d = step(moves, d, rng);
      line.push(d);
    }
    if (size === 8 && rng() < 0.6) { // the second half answers the first
      line.splice(4, 3, ...line.slice(0, 3));
      line[7] = step(moves, line[6], rng);
    }
    const last = line[size - 1];
    if (last !== line[0] && exits(moves, last).some(([x]) => x === line[0]) && new Set(line).size > 2) break;
  }
  // The same degree keeps the same quality, so the ear can follow it.
  const q = new Map<string, string>();
  const chord = (d: string, kind = moves[d]?.[0] ?? 'dom') => {
    if (!q.has(d + kind)) q.set(d + kind, pick(QUALITY[kind][o.color], rng));
    return `${d.replace('ø', '')}:${q.get(d + kind)}`.replace(/:$/, '');
  };
  const rich = o.color === 'jazz' ? 0.5 : o.color === 'ninth' ? 0.22 : 0.06;
  const bars = line.map((d, i) => {
    const next = line[(i + 1) % size];
    const via = INTO[next];
    return via && next !== d && rng() < rich ? `${chord(d)} ${chord(via, 'dom')}` : chord(d);
  });
  return text(bars, o.key, o.scale);
}

/** How rich some chords already are, so new ones match. */
export function colorOf(chords: string): Color {
  const list = chords.split(/[\s|]+/).filter((x) => /^[A-G]/.test(x)).map((x) => x.replace(/^[A-G][#b]?/, '').replace(/\/.*/, ''));
  const n = Math.max(1, list.length);
  const share = (re: RegExp) => list.filter((x) => re.test(x)).length / n;
  if (share(/^(7|9|13)/) > 0.7) return 'dom';
  if (share(/9|11|13/) > 0.4) return 'ninth';
  if (share(/7/) > 0.4) return share(/^(7|9|13)|b5/) > 0.2 ? 'jazz' : 'seventh';
  return share(/add|sus|7/) > 0.2 ? 'add' : 'triad';
}
