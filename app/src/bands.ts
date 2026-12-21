// Backing tracks. rollPlan() draws a plan from a genre's pools; makeBacking() turns a plan into a song.
import { transposeSymbol } from '@engine/lib/chords.js';
import { textToChords, type BarSpan } from './chordtext';
import { prefersFlats } from './compile';
import { GENRES, SOUND, type Feel, type Genre } from './genres';
import { familyOf, rigFx } from './fx';
import { PROGRESSIONS, easyKey, makeChords, newSeed, pick, progressionText, respell, type Rng } from './harmony';
import { barLen, meter, newId, newSong, newTrack, type Meter, type Pattern, type Song, type Track, type Voicing } from './model';
import { instrumentLabel } from './audio';

/** rig: ready-made effects, by id. */
/**
 * A part's volume in the mix. The instruments are matched in loudness (audio.ts), so this sets the balance by role:
 * drums a little over the bass, chords 2 to 3 dB under it; distorted guitars already sound big (measured 2026-12-22).
 */
export const level = (x: { instrument: string; volume: number }) => Math.min(1, Math.round(x.volume * 10 ** ((/crunch|drive/.test(x.instrument) ? 0 : 3) / 20) * 100) / 100);

export interface Part { instrument: string; rhythm: string; voicing: Voicing; volume: number; seed: number; rig?: string }
/** Everything that was picked. The same plan always gives the same track. */
export interface BackingPlan {
  genre: string; feel: string;
  key: string; scale: string; bpm: number; swing: number; meter: [number, number]; groups?: number[];
  drums: { kit: string; style: string; seed: number; busy: number; fills: number; rig?: string };
  bass: { instrument: string; style: string; seed: number; rig?: string };
  parts: Part[]; // the first one plays the chords the others follow
  chords: string; chordsB: string; form: string; // form: sections of a chorus, such as AABA
  times: number; plan: string; build: boolean;
}
/** What can be drawn again by itself, or held on to. */
export type Piece = 'feel' | 'key' | 'tempo' | 'chords' | 'drums' | 'bass' | 'parts';

export const FORMS: Record<string, string> = { A: 'One part, over and over', AB: 'Two parts, A B', AAB: 'A A B', AABA: 'A A B A', AABB: 'A A B B' };
export const KEY_PLANS: Record<string, [label: string, by: number]> = {
  stay: ['Same key', 0], fourth: ['Up a fourth', 5], half: ['Up a half step', 1], whole: ['Down a whole step', -2], minor: ['Up a minor third', 3],
};
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const nameOf = (key: string) => NAMES.indexOf(key.replace('C#', 'Db').replace('D#', 'Eb').replace('G#', 'Ab').replace('A#', 'Bb').replace('Gb', 'F#'));
export const keyUp = (key: string, by: number) => NAMES[(((nameOf(key) + by) % 12) + 12) % 12];

/** Chord text in another key, bar lines and all. */
export const moveText = (text: string, by: number, key: { key: string; scale: string }) =>
  respell(text.replace(/[^\s|]+/g, (t) => (/^[A-G]/.test(t) ? transposeSymbol(t, by, prefersFlats(key)) : t)), key);

export const feelOf = (p: { genre: string; feel: string }): { genre: Genre; feel: Feel } => {
  const genre = GENRES.find((g) => g.id === p.genre) ?? GENRES[0];
  return { genre, feel: genre.feels.find((f) => f.id === p.feel) ?? genre.feels[0] };
};

export const meterOf = (p: BackingPlan): Meter => meter(p.meter[0], p.meter[1], p.groups);
/** New chords for the B part, in the same key. */
export const newB = (p: BackingPlan, rng: Rng = Math.random) => makeChords({ key: p.key, scale: p.scale, color: feelOf(p).feel.color, away: rng() < 0.7, bars: rng() < 0.5 ? 4 : 8 }, rng);

// --- drawing ---------------------------------------------------------------------------------------

const between = ([lo, hi]: [number, number], rng: Rng) => lo + (hi - lo) * rng();
/** Sounds that can stand in for each other now and then. */
const SWAPS: Record<string, string[]> = {
  piano: ['epiano', 'wurli'], epiano: ['wurli', 'epiano2'], wurli: ['epiano'], strings: ['pad', 'choir'], pad: ['strings', 'choir'], vibes: ['marimba'], jazzGuitar: ['cleanGuitar'], steel: ['nylon'], violin: ['harmonica', 'accordion'],
};

/** Effects that suit an instrument in this plan's genre. */
export function drawRig(p: BackingPlan, instrument: string, rng: Rng = Math.random): string {
  const fam = familyOf(instrument);
  return pick(SOUND[p.feel]?.[fam] ?? SOUND[p.genre]?.[fam] ?? [''], rng);
}

export function drawPiece(p: BackingPlan, piece: Piece, rng: Rng = Math.random): BackingPlan {
  const { genre, feel } = feelOf(p);
  switch (piece) {
    case 'feel': return rollPlan({ genre: p.genre, not: p.feel }, rng);
    case 'key': {
      const pool = (rng() < 0.75 ? genre.keys.split(' ') : NAMES).filter((k) => nameOf(k) !== nameOf(p.key));
      return inKey(p, pick(pool, rng));
    }
    case 'tempo': return { ...p, bpm: Math.round(between(feel.bpm, rng)), swing: feel.swing ? Math.round(between(feel.swing, rng) * 100) / 100 : 0 };
    case 'chords': return { ...p, ...drawChords(p.key, feel, rng) };
    case 'drums': return { ...p, drums: { kit: pick(feel.kit ?? ['drums'], rng), rig: drawRig(p, 'drums', rng), style: pick(feel.drums, rng), seed: newSeed(rng), busy: pick(feel.busy ?? [0, 1, 1, 1, 2], rng), fills: pick([4, 4, 8, 8, 2], rng) } };
    case 'bass': {
      const [instrument, style] = pick(feel.bass, rng).split(' ');
      return { ...p, bass: { instrument, style, seed: newSeed(rng), rig: drawRig(p, instrument, rng) } };
    }
    case 'parts': {
      const line = pick(feel.lineups, rng);
      const some = line.length > 1 && rng() < 0.15 ? line.slice(0, -1) : line;
      return {
        ...p, build: rng() < 0.4,
        parts: some.map((x) => {
          const [instrument, rhythm, voicing, volume] = x.split(' ');
          const other = SWAPS[instrument];
          const played = other && rng() < 0.18 ? pick(other, rng) : instrument;
          return { instrument: played, rig: drawRig(p, played, rng), rhythm, voicing: voicing as Voicing, volume: +volume, seed: newSeed(rng) };
        }),
      };
    }
  }
}

function drawChords(home: string, feel: Feel, rng: Rng) {
  let scale = pick(feel.modes, rng);
  let key = easyKey(home, scale);
  let chords: string;
  if (rng() < (feel.made ?? 0.4)) chords = makeChords({ key, scale, color: feel.color }, rng);
  else {
    const id = pick(feel.chords, rng);
    const pr = PROGRESSIONS.find((x) => x.id === id)!;
    scale = pr.scale;
    key = easyKey(home, scale);
    const bars = pr.bars.split('|');
    // A four-chord loop can start on any of its chords.
    const turn = bars.length === 4 && new Set(bars).size === 4 && rng() < 0.2 ? 1 + Math.floor(rng() * 3) : 0;
    chords = progressionText({ ...pr, bars: [...bars.slice(turn), ...bars.slice(0, turn)].join('|') }, key);
  }
  const form = pick(feel.forms ?? ['A'], rng);
  return { key, scale, chords, form, chordsB: form === 'A' ? '' : makeChords({ key, scale, color: feel.color, away: rng() < 0.7, bars: rng() < 0.5 ? 4 : 8 }, rng) };
}

/** A new track. Pieces in `hold` are kept from `from`. */
export function rollPlan(o: { genre?: string; feel?: string; not?: string; from?: BackingPlan; hold?: Piece[] } = {}, rng: Rng = Math.random): BackingPlan {
  const hold = o.from ? o.hold ?? [] : [];
  const had = o.from;
  let genre = GENRES.find((g) => g.id === o.genre) ?? pick(GENRES, rng);
  let feel = genre.feels.find((f) => f.id === o.feel) ?? pick(genre.feels.length > 1 ? genre.feels.filter((f) => f.id !== o.not) : genre.feels, rng);
  if (had && hold.includes('feel')) ({ genre, feel } = feelOf(had));
  let p: BackingPlan = {
    genre: genre.id, feel: feel.id, key: 'C', scale: 'major', bpm: 100, swing: 0, meter: pick(feel.meter ?? [[4, 4]], rng),
    drums: { kit: 'drums', style: 'rock', seed: 0, busy: 1, fills: 4 }, bass: { instrument: 'fingerBass', style: 'roots', seed: 0 }, parts: [],
    chords: '', chordsB: '', form: 'A', times: 4, plan: had?.plan ?? 'stay', build: false,
  };
  for (const piece of ['key', 'tempo', 'drums', 'bass', 'parts', 'chords'] as const) p = drawPiece(p, piece, rng);
  if (had) {
    if (hold.includes('feel')) p = { ...p, meter: had.meter, groups: had.groups };
    if (hold.includes('tempo')) p = { ...p, bpm: had.bpm };
    if (hold.includes('drums')) p = { ...p, drums: had.drums };
    if (hold.includes('bass')) p = { ...p, bass: had.bass };
    if (hold.includes('parts')) p = { ...p, parts: had.parts, build: had.build };
    const from = hold.includes('chords') ? { ...p, key: had.key, scale: had.scale, chords: had.chords, chordsB: had.chordsB, form: had.form } : p;
    p = hold.includes('key') ? inKey(from, had.key) : hold.includes('chords') ? inKey(from, p.key) : from;
  }
  return { ...p, times: had && p.plan !== 'stay' ? had.times : timesFor(p) };
}
/** The same plan in another key. */
export function inKey(p: BackingPlan, name: string): BackingPlan {
  const key = easyKey(name, p.scale);
  const by = (nameOf(key) - nameOf(p.key) + 12) % 12;
  const to = { key, scale: p.scale };
  return by ? { ...p, key, chords: moveText(p.chords, by, to), chordsB: moveText(p.chordsB, by, to) } : { ...p, key };
}
/** Choruses for three minutes or so. */
function timesFor(p: BackingPlan) {
  const m = meterOf(p);
  const secs = ((sectionsOf(p, m).reduce((n, s) => n + s.bars, 0) * barLen(m)) / 480) * (60 / p.bpm);
  return Math.max(secs > 120 ? 1 : 2, Math.min(12, Math.round(180 / secs)));
}

// --- making the song ----------------------------------------------------------------------------------

/** Read the chords. A short progression repeats until it fills eight bars, so a section has some length. */
export function readChords(text: string, m: Meter) {
  const len = barLen(m);
  const r = textToChords(text, (i): BarSpan => ({ at: i * len, len, meter: m }));
  return { ...r, section: r.bars * Math.max(1, Math.ceil(8 / r.bars)) };
}
function sectionsOf(p: BackingPlan, m: Meter) {
  const a = readChords(p.chords, m);
  const b = p.form.includes('B') && p.chordsB.trim() ? readChords(p.chordsB, m) : null;
  return [...(b?.chords.length ? p.form : 'A')].map((letter) => ({ letter, read: letter === 'B' ? b! : a, bars: (letter === 'B' ? b! : a).section }));
}
/** Bars in one chorus, all of its sections together. */
export const chorusBars = (p: BackingPlan) => sectionsOf(p, meterOf(p)).reduce((n, s) => n + s.bars, 0);

export function makeBacking(p: BackingPlan): Song {
  const { feel } = feelOf(p);
  const m = meterOf(p);
  const len = barLen(m);
  const by = (KEY_PLANS[p.plan] ?? KEY_PLANS.stay)[1];
  const form = sectionsOf(p, m);
  const multi = form.length > 1;
  const s = newSong({ title: `${feel.label} in ${p.key}`, key: p.key, scale: p.scale, swing: p.swing, tempos: [{ at: 0, bpm: p.bpm }], meters: [{ bar: 0, meter: m }], view: { lanes: ['fall'] } });

  const [lead, ...extras] = p.parts;
  const heavy = p.parts.filter((x) => familyOf(x.instrument) === 'heavy');
  /** Two distorted guitars go hard left and right instead of each being doubled. */
  const sound = (x: { instrument: string; rig?: string }): Partial<Track> => {
    const pair = heavy.length > 1 && heavy.includes(x as Part);
    const fx = rigFx(x.rig).filter((f) => !(pair && f.type === 'wide'));
    return { instrument: x.instrument, ...(fx.length && { fx }), ...(pair && { pan: heavy.indexOf(x as Part) % 2 ? 0.8 : -0.8 }) };
  };
  const names = new Map<string, number>();
  const label = (instrument: string) => { // two guitars get numbers
    const n = (names.get(instrument) ?? 0) + 1;
    names.set(instrument, n);
    return instrumentLabel(instrument) + (n > 1 ? ` ${n}` : '');
  };
  const comp = newTrack({ name: label(lead.instrument), ...sound(lead), volume: level(lead), color: 3 });
  const spots: { letter: string; at: number; dur: number; nth: number }[] = [];
  const made = new Map<string, string>(); // one chord pattern per section letter and key
  let bar = 0;
  for (let i = 0; i < p.times; i++) {
    const up = (((by * i) % 12) + 12) % 12;
    const key = up ? easyKey(keyUp(p.key, up), p.scale) : p.key;
    if (by && i) s.keys.push({ bar, key, scale: p.scale });
    form.forEach((x, k) => {
      const again = form.slice(0, k).filter((y) => y.letter === x.letter).length;
      const twice = form.filter((y) => y.letter === x.letter).length > 1;
      s.sections.push({ bar, name: multi ? `${i + 1}: ${x.letter}${twice ? again + 1 : ''}` : `Chorus ${i + 1}` });
      const id = `${x.letter}${up}`;
      if (!made.has(id)) {
        const pid = newId();
        const flats = prefersFlats({ key, scale: p.scale });
        s.patterns[pid] = {
          id: pid, type: 'chords', name: `Chords${multi ? ` ${x.letter}` : ''}${by ? ` in ${key}` : ''}`, len: x.read.bars * len, voicing: lead.voicing, rhythm: lead.rhythm, seed: lead.seed + (x.letter === 'B' ? 1 : 0),
          chords: x.read.chords.map((c) => (up && c.sym !== 'N.C.' ? { ...c, sym: respell(transposeSymbol(c.sym, up, flats), { key, scale: p.scale }) } : { ...c })),
        };
        made.set(id, pid);
      }
      comp.clips.push({ id: newId(), at: bar * len, dur: x.bars * len, pattern: made.get(id)! });
      spots.push({ letter: x.letter, at: bar * len, dur: x.bars * len, nth: spots.length });
      bar += x.bars;
    });
  }
  s.bars = bar;

  /** A track with one pattern per letter. Neighboring sections with the same letter share a clip. */
  const track = (t: Partial<Track>, from: number, pattern: (id: string, second: number) => Pattern) => {
    const ids: Record<string, string> = {};
    const out = newTrack(t);
    let last = '';
    for (const x of spots.slice(from)) {
      if (x.letter === last) { out.clips[out.clips.length - 1].dur += x.dur; continue; }
      last = x.letter;
      if (!ids[x.letter]) {
        const id = (ids[x.letter] = newId());
        s.patterns[id] = pattern(id, x.letter === 'B' ? 1 : 0);
      }
      out.clips.push({ id: newId(), at: x.at, dur: x.dur, pattern: ids[x.letter] });
    }
    return out;
  };
  const follow = { type: 'follow', len, harmony: comp.id, rhythmFrom: null, octave: 0 } as const;
  const tag = (second: number) => (multi ? ` ${second ? 'B' : 'A'}` : '');
  s.tracks = [
    track({ name: 'Drums', kind: 'drums', ...sound({ instrument: p.drums.kit, rig: p.drums.rig }), volume: 0.5, color: 0 }, 0, (id, b) => ({ id, type: 'beat', name: `${feel.label}${tag(b)}`, len, style: p.drums.style, meter: null, fills: p.drums.fills, busy: p.drums.busy, seed: p.drums.seed + b })),
    track({ name: 'Bass', ...sound(p.bass), volume: 0.8, color: 2 }, 0, (id, b) => ({ ...follow, id, name: `Bass line${tag(b)}`, role: 'bass', style: p.bass.style, voicing: 'piano', seed: p.bass.seed + b })),
    comp,
    ...extras.map((x, i) => track({ name: label(x.instrument), ...sound(x), volume: level(x), color: 4 + i }, p.build && spots.length > 1 ? 1 : 0, (id, b) => ({
      ...follow, id, name: `${instrumentLabel(x.instrument)} part${tag(b)}`, role: x.rhythm.startsWith('arp') ? 'arp' : 'chords', style: x.rhythm, voicing: x.voicing, seed: x.seed + b,
    }))),
  ];
  return s;
}
