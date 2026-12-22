// Backing tracks. rollPlan() draws a plan from a genre's pools; makeBacking() turns a plan into a song.
import { transposeSymbol } from '@engine/lib/chords.js';
import { textToChords, type BarSpan } from './chordtext';
import { chordOf, prefersFlats } from './compile';
import { GENRES, SOUND, type Feel, type Genre } from './genres';
import { familyOf, rigFx } from './fx';
import { PROGRESSIONS, easyKey, makeChords, newSeed, pick, progressionText, respell, type Rng } from './harmony';
import { barLen, meter, newId, newSong, newTrack, type BeatOnly, type Level, type Meter, type Pattern, type Song, type Track, type Voicing } from './model';
import { instrumentLabel } from './audio';
import { isGuitar } from './fx';
import { RHYTHMIC } from './groove';
import { pocketFor, rangeOf } from './players';

/** rig: ready-made effects, by id. */
/**
 * A part's volume in the mix. The instruments are matched in loudness (audio.ts), so this sets the balance by role:
 * drums a little over the bass, chords 2 to 3 dB under it; distorted guitars just under the drums (measured 2026-12-23).
 */
export const level = (x: { instrument: string; volume: number }) => Math.min(1, Math.round(x.volume * 10 ** ((/crunch|drive/.test(x.instrument) ? 4 : 3) / 20) * 100) / 100);

/** A section's chords are written out in its own key: `up` semitones over the song's. */
export interface Section {
  id: string; name: string; chords: string; up?: number; scale?: string;
  once?: boolean; // as long as its chords are, instead of filling eight bars
}
export interface Part { instrument: string; rhythm: string; voicing: Voicing; volume: number; seed: number; rig?: string }
/** Everything that was picked. The same plan always gives the same track. */
export interface BackingPlan {
  genre: string; feel: string;
  key: string; scale: string; bpm: number; swing: number; meter: [number, number]; groups?: number[];
  drums: { kit: string; style: string; seed: number; busy: number; fills: number; rig?: string };
  bass: { instrument: string; style: string; seed: number; rig?: string };
  parts: Part[]; // the first one plays the chords the others follow
  sections: Section[]; form: string; // form: the order of the sections in one round, by id, such as AABA
  times: number; plan: string; build: boolean;
  shape?: boolean; // verses hold back, choruses go all out
  ends?: boolean; // an intro and an ending
  pocket?: string; // how the band sits around the beat; without it, what suits the feel
}
/** What can be drawn again by itself, or held on to. */
export type Piece = 'feel' | 'key' | 'tempo' | 'chords' | 'drums' | 'bass' | 'parts';

/** Common orders. A comes first, B is the other part, C the bridge. */
export const FORMS = ['A', 'AB', 'AAB', 'AABA', 'AABB', 'ABC', 'AABC', 'ABABCB', 'AABACA'];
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
  const has = (g: Genre) => g.feels.some((f) => f.id === p.feel); // a feel may have moved to another genre
  const genre = GENRES.find((g) => g.id === p.genre && has(g)) ?? GENRES.find(has) ?? GENRES.find((g) => g.id === p.genre) ?? GENRES[0];
  return { genre, feel: genre.feels.find((f) => f.id === p.feel) ?? genre.feels[0] };
};

export const meterOf = (p: BackingPlan): Meter => meter(p.meter[0], p.meter[1], p.groups);
/** The key a section is in. */
export const keyOf = (p: { key: string; scale: string }, s: { up?: number; scale?: string }) => {
  const scale = s.scale ?? p.scale;
  return { key: easyKey(s.up ? keyUp(p.key, s.up) : p.key, scale), scale };
};
/** Plans saved before sections had a list of their own. */
export function upgradePlan(x: any): BackingPlan | null {
  if (!x || x.sections) return x;
  const { chords, chordsB, ...p } = x;
  return { ...p, sections: [{ id: 'A', name: 'A', chords }, ...(p.form.includes('B') ? [{ id: 'B', name: 'B', chords: chordsB }] : [])] };
}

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
    case 'chords': return { ...p, ...drawChords(p.key, genre, feel, rng) };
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

const LETTERS = ['A', 'B', 'Bridge'];
const SONG = ['Verse', 'Chorus', 'Bridge'];
const SONG_GENRES = new Set(['rock', 'pop', 'soul', 'reggae', 'country', 'fusion', 'jfusion', 'electronic']);

/** Chords for a section after the first. They may move to another key, and then the last bar leads home. */
function otherChords(p: { key: string; scale: string }, id: string, feel: Feel, rng: Rng): Pick<Section, 'chords' | 'up'> {
  const up = feel.lift && rng() < (id === 'B' ? 0.25 : 0.75) ? pick(feel.lift, rng) : id === 'C' && rng() < 0.25 ? 5 : 0;
  const key = keyOf(p, { up });
  const known = PROGRESSIONS.filter((x) => { const n = x.bars.split('|').length; return feel.chords.includes(x.id) && x.scale === p.scale && n >= 4 && n <= 8; });
  let chords = known.length && rng() < 0.5 * (1 - (feel.made ?? 0.4)) ? progressionText(pick(known, rng), key.key) : makeChords({ ...key, color: feel.color, away: rng() < 0.7, bars: up || rng() < 0.5 ? 8 : 4 }, rng);
  if (!up) return { chords };
  const bars = chords.split(' | ');
  const eight = bars.length < 8 ? [...bars, ...bars] : bars;
  const home = /minor|phrygian/i.test(p.scale) || feel.color === 'jazz' || feel.color === 'seventh' ? 'V:7' : feel.color === 'ninth' ? 'V:9sus4' : 'V';
  chords = [...eight.slice(0, -1), progressionText({ id: '', label: '', scale: p.scale, bars: home }, p.key)].join(' | ');
  return { chords, up };
}
/** One more section for a plan, with chords of its own. */
export function newSection(p: BackingPlan, id = nextId(p), rng: Rng = Math.random): Section {
  const n = id.charCodeAt(0) - 65;
  return { id, name: (p.sections[0]?.name === SONG[0] ? SONG : LETTERS)[n] ?? `Part ${id}`, ...otherChords(p, id, feelOf(p).feel, rng) };
}
export const nextId = (p: BackingPlan) => [...'ABCDEFGH'].find((x) => !p.sections.some((s) => s.id === x)) ?? '';
/** Other chords for one section. The first one sets the key for the rest, so it stays in it. */
export function redraw(p: BackingPlan, id: string, rng: Rng = Math.random): BackingPlan {
  const { feel } = feelOf(p);
  const first = p.sections[0].id === id;
  return { ...p, sections: p.sections.map((s) => (s.id !== id ? s : first
    ? { ...s, chords: makeChords({ ...keyOf(p, s), color: feel.color }, rng) }
    : { id: s.id, name: s.name, ...otherChords(p, id, feel, rng) })) };
}
/** Another order. Sections it needs and that aren't there yet are written. */
export function arrange(p: BackingPlan, form: string, rng: Rng = Math.random): BackingPlan {
  let q = { ...p, form };
  for (const id of new Set(form)) if (!q.sections.some((s) => s.id === id)) q = { ...q, sections: [...q.sections, newSection(q, id, rng)] };
  return q;
}

function drawChords(home: string, genre: Genre, feel: Feel, rng: Rng) {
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
  let form = pick(feel.forms ?? ['A'], rng);
  const songlike = SONG_GENRES.has(genre.id) && form !== 'A' && form !== 'AABA';
  if (songlike && !form.includes('C') && rng() < 0.35) form = pick(['ABABCB', 'AABC', 'ABABCB'], rng);
  const names = songlike ? SONG : LETTERS;
  const others = [...new Set(form)].filter((id) => id !== 'A').sort();
  return { key, scale, form, sections: [{ id: 'A', name: names[0], chords }, ...others.map((id): Section => ({ id, name: names[id.charCodeAt(0) - 65], ...otherChords({ key, scale }, id, feel, rng) }))] };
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
    sections: [], form: 'A', times: 4, plan: had?.plan ?? 'stay', build: false, shape: had?.shape ?? true, ends: had?.ends ?? true, pocket: pocketFor(genre.id, feel.id),
  };
  for (const piece of ['key', 'tempo', 'drums', 'bass', 'parts', 'chords'] as const) p = drawPiece(p, piece, rng);
  if (had) {
    if (hold.includes('feel')) p = { ...p, meter: had.meter, groups: had.groups };
    if (hold.includes('tempo')) p = { ...p, bpm: had.bpm, pocket: had.pocket };
    if (hold.includes('drums')) p = { ...p, drums: had.drums };
    if (hold.includes('bass')) p = { ...p, bass: had.bass };
    if (hold.includes('parts')) p = { ...p, parts: had.parts, build: had.build };
    const from = hold.includes('chords') ? { ...p, key: had.key, scale: had.scale, sections: had.sections, form: had.form } : p;
    p = hold.includes('key') ? inKey(from, had.key) : hold.includes('chords') ? inKey(from, p.key) : from;
  }
  return { ...p, times: had && p.plan !== 'stay' ? had.times : timesFor(p) };
}
/** The same plan in another key. */
export function inKey(p: BackingPlan, name: string): BackingPlan {
  const key = easyKey(name, p.scale);
  const by = (nameOf(key) - nameOf(p.key) + 12) % 12;
  const to = { key, scale: p.scale };
  return by ? { ...p, key, sections: p.sections.map((s) => ({ ...s, chords: moveText(s.chords, by, keyOf(to, s)) })) } : { ...p, key };
}
/** Rounds for three minutes or so. */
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
  const all = new Map(p.sections.map((s, nth) => { const read = readChords(s.chords, m); return [s.id, { ...s, nth, letter: s.id, read, bars: s.once ? read.bars : read.section }]; }));
  const list = [...p.form].flatMap((id) => all.get(id) ?? []);
  return list.length ? list : [...all.values()].slice(0, 1);
}
/** Can this be played? Sections that aren't in the order don't matter. */
export const works = (p: BackingPlan) => sectionsOf(p, meterOf(p)).every((s) => !s.read.bad.length && s.read.chords.length > 0);
/** Bars in one round, all of its sections together. */
export const roundBars = (p: BackingPlan) => sectionsOf(p, meterOf(p)).reduce((n, s) => n + s.bars, 0);

/** Which parts share a stretch of the keyboard: about where each voicing sits. */
const CENTER: Record<Voicing, number> = { piano: 58, rh: 67, shell: 60, guitar: 55, power: 45 };

/** How much the band plays in each section: a song grows, and lands on its choruses. */
function levelsOf(p: BackingPlan, form: { letter: string; name: string }[]): Level[] {
  const all = Array.from({ length: p.times }, () => form).flat();
  if (!p.shape) return all.map(() => 1);
  const last = all.length - 1;
  const letters = new Set(form.map((x) => x.letter)).size;
  if (letters === 1) return all.map((_, i) => (!i ? 0 : i === last || i % 4 === 3 ? 2 : 1)); // one section: a small start, a high point now and then
  return all.map((x, i) => {
    if (i === last && x.letter !== 'C') return 2;
    if (/bridge/i.test(x.name) || x.letter === 'C') return 0;
    if (/chorus/i.test(x.name)) return 2;
    if (/verse/i.test(x.name)) return i % form.length === 0 && i < form.length ? 0 : all[i - 1]?.letter === x.letter ? 1 : 0;
    return !i ? 0 : x.letter === 'A' ? 1 : i > last / 2 ? 2 : 1;
  });
}

export function makeBacking(p: BackingPlan): Song {
  const { feel } = feelOf(p);
  const m = meterOf(p);
  const len = barLen(m);
  const by = (KEY_PLANS[p.plan] ?? KEY_PLANS.stay)[1];
  const form = sectionsOf(p, m);
  const multi = form.length > 1;
  const s = newSong({ title: `${feel.label} in ${p.key}`, ...keyOf(p, form[0]), swing: p.swing, pocket: p.pocket ?? pocketFor(p.genre, p.feel), tempos: [{ at: 0, bpm: p.bpm }], meters: [{ bar: 0, meter: m }], view: { lanes: ['fall'] } });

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
  const levels = levelsOf(p, form);
  const spots: { letter: string; name: string; at: number; dur: number; nth: number; level: Level }[] = [];
  const made = new Map<string, string>(); // one chord pattern per section letter and key
  // An intro takes eight seconds or so. The hi-hat and the chords begin, then the bass, and a fill leads in.
  const intro = !p.ends ? 0 : ((len * 4) / 480) * (60 / p.bpm) <= 9 && form[0].read.bars % 4 === 0 ? 4 : 2;
  let bar = intro;
  if (intro) s.sections.push({ bar: 0, name: 'Intro' });
  let now = JSON.stringify(keyOf(p, form[0]));
  for (let i = 0; i < p.times; i++) {
    const up = (((by * i) % 12) + 12) % 12;
    form.forEach((x, k) => {
      const again = form.slice(0, k).filter((y) => y.letter === x.letter).length;
      const twice = form.filter((y) => y.letter === x.letter).length > 1;
      s.sections.push({ bar, name: multi ? `${p.times > 1 ? `${i + 1}: ` : ''}${x.name}${twice ? (x.name.length > 1 ? ' ' : '') + (again + 1) : ''}` : `Round ${i + 1}` });
      const home = keyOf(p, x);
      const key = up ? { ...home, key: easyKey(keyUp(home.key, up), home.scale) } : home;
      if (JSON.stringify(key) !== now) s.keys.push({ bar, ...key });
      now = JSON.stringify(key);
      const id = `${x.letter}${up}`;
      if (!made.has(id)) {
        const pid = newId();
        const flats = prefersFlats(key);
        s.patterns[pid] = {
          id: pid, type: 'chords', name: `Chords${multi ? `, ${x.name}` : ''}${by ? ` in ${key.key}` : ''}`, len: x.read.bars * len, voicing: lead.voicing, rhythm: lead.rhythm, seed: lead.seed + x.nth,
          chords: x.read.chords.map((c) => (up && chordOf(c.sym) ? { ...c, sym: respell(transposeSymbol(c.sym, up, flats), key) } : { ...c })),
        };
        made.set(id, pid);
      }
      const level = levels[spots.length];
      comp.clips.push({ id: newId(), at: bar * len, dur: x.bars * len, pattern: made.get(id)!, ...(level !== 1 && { level }) });
      spots.push({ letter: x.letter, name: x.name, at: bar * len, dur: x.bars * len, nth: x.nth, level });
      bar += x.bars;
    });
  }
  const over = bar * len; // where the last chord goes
  if (intro) {
    comp.clips.unshift({ id: newId(), at: 0, dur: intro * len, pattern: comp.clips[0].pattern, level: 0 });
    // Home: the chord on the first note of the key, if the first section has one.
    const up = (((by * (p.times - 1)) % 12) + 12) % 12;
    const home = s.patterns[made.get(`${form[0].letter}${up}`)!] as Extract<Pattern, { type: 'chords' }>;
    const key = up ? easyKey(keyUp(keyOf(p, form[0]).key, up), p.scale) : keyOf(p, form[0]).key;
    const real = home.chords.filter((c) => chordOf(c.sym));
    const last = real.find((c) => c.sym.match(/^[A-G][b#]?/)?.[0] === key && !c.sym.includes('/')) ?? real[0];
    const id = newId();
    s.patterns[id] = { id, type: 'chords', name: 'Last chord', len, voicing: lead.voicing, rhythm: 'sustain', chords: [{ at: 0, sym: last.sym }] };
    comp.clips.push({ id: newId(), at: over, dur: len, pattern: id });
    const same = JSON.stringify({ key, scale: keyOf(p, form[0]).scale });
    if (same !== now) s.keys.push({ bar, ...JSON.parse(same) });
    s.sections.push({ bar, name: 'Ending' });
    bar++;
  }
  s.bars = bar;

  /** A track with one pattern per letter. Neighboring sections with the same letter share a clip. */
  const track = (t: Partial<Track>, sits: (i: number) => boolean, pattern: (id: string, nth: number, tag: string) => Pattern) => {
    const ids: Record<string, string> = {};
    const out = newTrack(t);
    let last = '';
    spots.forEach((x, i) => {
      if (sits(i)) return void (last = '');
      if (x.letter + x.level === last) return void (out.clips[out.clips.length - 1].dur += x.dur);
      last = x.letter + x.level;
      if (!ids[x.letter]) {
        const id = (ids[x.letter] = newId());
        s.patterns[id] = pattern(id, x.nth, multi ? `, ${x.name}` : '');
      }
      out.clips.push({ id: newId(), at: x.at, dur: x.dur, pattern: ids[x.letter], ...(x.level !== 1 && { level: x.level }) });
    });
    return out;
  };
  const follow = { type: 'follow', len, harmony: comp.id, rhythmFrom: null, octave: 0 } as const;
  const always = () => false;
  const drums = track({ name: 'Drums', kind: 'drums', ...sound({ instrument: p.drums.kit, rig: p.drums.rig }), volume: 0.5, color: 0 }, always, (id, n, tag) => ({ id, type: 'beat', name: `${feel.label}${tag}`, len, style: p.drums.style, meter: null, fills: p.drums.fills, busy: p.drums.busy, seed: p.drums.seed + n }));
  const bass = track({ name: 'Bass', ...sound(p.bass), volume: 0.8, color: 2 }, always, (id, n, tag) => ({ ...follow, id, name: `Bass line${tag}`, role: 'bass', style: p.bass.style, voicing: 'piano', seed: p.bass.seed + n, lock: drums.id }));
  /** An extra player sits out the start, and one of them the other quiet sections. */
  const sitsOut = (i: number) => (k: number) => spots.length > 1 && ((p.build && !k) || (!!p.shape && spots[k].level === 0 && (!k || i === extras.length - 1)));
  const more = extras.map((x, i) => {
    const before = p.parts.slice(0, i + 1);
    const pair = heavy.includes(x) && before.some((y) => heavy.includes(y)); // meant to play the same
    const crowd = before.find((y) => Math.abs(CENTER[y.voicing] - CENTER[x.voicing]) < 8);
    const range = rangeOf(x.instrument);
    // In the same place as another part: go up an octave, if the instrument has the room.
    const octave = crowd && !pair && !isGuitar(x.instrument) && range.voices > 1 && range.hi >= CENTER[x.voicing] + 21 ? 1 : 0;
    const gaps = !pair && RHYTHMIC.has(x.rhythm) && RHYTHMIC.has(lead.rhythm);
    const phrases = range.voices === 1 && x.instrument !== 'synthLead' && /^(swells|sustain)$/.test(x.rhythm);
    return track({ name: label(x.instrument), ...sound(x), volume: level(x), color: 4 + i }, sitsOut(i), (id, n, tag) => ({
      ...follow, id, name: `${instrumentLabel(x.instrument)} part${tag}`, role: x.rhythm.startsWith('arp') ? 'arp' : 'chords', style: x.rhythm, voicing: x.voicing, seed: x.seed + n, octave, ...(gaps && { gaps }), ...(phrases && { phrases }),
    }));
  });
  if (intro) {
    const put = (t: Track, at: number, bars: number, x: Pattern) => { s.patterns[x.id] = x; t.clips.push({ id: newId(), at, dur: bars * len, pattern: x.id }); };
    const beat = (name: string, only: BeatOnly): Pattern => ({ id: newId(), type: 'beat', name, len, style: p.drums.style, meter: null, fills: 0, busy: 0, seed: p.drums.seed, only, open: true });
    put(drums, 0, intro - 1, beat('Intro', 'time'));
    put(drums, (intro - 1) * len, 1, beat('Way in', 'fill'));
    put(drums, over, 1, beat('Last hit', 'hit'));
    bass.clips.push({ id: newId(), at: (intro / 2) * len, dur: (intro / 2) * len, pattern: bass.clips[0].pattern, level: 0 });
    put(bass, over, 1, { ...follow, id: newId(), name: 'Last note', role: 'bass', style: 'sub', voicing: 'piano', seed: 0 });
    more.forEach((t, i) => put(t, over, 1, { ...follow, id: newId(), name: 'Last chord', role: 'chords', style: 'sustain', voicing: extras[i].voicing }));
    for (const t of [drums, bass, ...more]) t.clips.sort((a, b) => a.at - b.at);
  }
  s.tracks = [drums, bass, comp, ...more];
  return s;
}
