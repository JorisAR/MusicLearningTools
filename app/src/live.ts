// Live playing: the band of a backing plan follows chords you hold instead of chords that were written.
import { pitchClass, SCALES } from '@engine/lib/theory.js';
import { detectChord } from '@engine/lib/chords.js';
import { makeBacking, meterOf, type BackingPlan } from './bands';
import { prefersFlats } from './compile';
import { respell, type Color } from './harmony';
import { PPQ, REST, barLen, newId, newTrack, type BeatOnly, type ChordAt, type Level, type Meter, type Note, type Pattern, type Song } from './model';

interface Key { key: string; scale: string }
export const LIVE_BARS = 8; // the band's part comes round after this many

/** The chord that belongs on a note of the key: every other note of the scale. Off the scale it is a dominant. */
export function chordOn(pc: number, k: Key, color: Color): string {
  const scale = (SCALES[k.scale]?.intervals.length === 7 ? SCALES[k.scale].intervals : SCALES[/minor|blues|dorian/i.test(k.scale) ? 'minor' : 'major'].intervals) as number[];
  const home = pitchClass(k.key) as number;
  const i = scale.indexOf((pc - home + 12) % 12);
  const flats = prefersFlats(k);
  const pcs = i < 0 ? [pc, pc + 4, pc + 7, pc + 10] : Array.from({ length: /triad|add/.test(color) ? 3 : 4 }, (_, n) => home + scale[(i + n * 2) % 7]);
  return respell(detectChord(pcs.map((x) => x % 12), pc, flats), k);
}
/** The seven chords of the key, for buttons. */
export function padsFor(k: Key, color: Color): string[] {
  const home = pitchClass(k.key) as number;
  const names = SCALES[k.scale]?.intervals.length === 7 ? k.scale : /minor|blues|dorian/i.test(k.scale) ? 'minor' : 'major';
  return (SCALES[names].intervals as number[]).map((x) => chordOn((home + x) % 12, k, color));
}
/** Name what is held. One key gives the chord on that note if `easy`; two are too few to tell. */
export function heldChord(pitches: number[], k: Key, color: Color, easy: boolean): string | null {
  const low = Math.min(...pitches);
  const pcs = [...new Set(pitches.map((p) => p % 12))];
  if (pcs.length === 1) return easy ? chordOn(pcs[0], k, color) : null;
  if (pcs.length < 3) return null;
  const sym = detectChord(pcs, low % 12, prefersFlats(k));
  return sym && respell(sym, k);
}

// --- the show: what every bar does --------------------------------------------------------------------

export type { Level }; // light, as the plan says, full
export interface Slot {
  id: string; // the plan's section
  level: Level;
  fill?: boolean;
  intro?: 1 | 2; // its two bars: hi-hat and chords, then the bass and a fill
  end?: boolean; // the last chord
  silent?: boolean; // after the end
}
/** Bars from the start. After the last one that is written, its section just goes on. */
export interface Show { bar: number; slots: Slot[] }

const plain = ({ id, level }: Slot): Slot => ({ id, level });
export const slotAt = (s: Show, n: number): Slot => s.slots[n] ?? plain(s.slots[s.slots.length - 1]);
export const newShow = (id: string, level: Level, intro = false): Show => ({ bar: 0, slots: intro ? [{ id, level, intro: 1 }, { id, level, intro: 2, fill: true }, { id, level }] : [{ id, level }] });

export type Cue = { fill: true } | { section: string; fill: boolean } | { level: Level } | { ending: true };
/** Ask for something. It starts at the next bar line, and fills start right away. `late`: this bar is nearly over, so leave it alone. */
export function cue(s: Show, c: Cue, late = false): Show {
  const at = s.bar + (late ? 1 : 0);
  const slots = Array.from({ length: Math.max(s.slots.length, at + 1) }, (_, n) => slotAt(s, n));
  const here = slots[at];
  if (here.end || here.silent) return s;
  if ('fill' in c && !('section' in c)) slots[at] = { ...here, fill: true };
  else if ('section' in c) {
    slots.length = at + 1;
    // The section that plays already: take back what was asked before.
    if (c.section === here.id) slots[at] = { ...here, fill: !!here.intro && here.fill };
    else {
      if (c.fill) slots[at] = { ...here, fill: true };
      slots.push({ id: c.section, level: here.level });
    }
  } else if ('level' in c) {
    if (slots.length === at + 1) slots.push(plain(here));
    for (let n = at + 1; n < slots.length; n++) slots[n] = { ...slots[n], level: c.level };
  } else {
    const ending = slots.some((x, n) => n > at && x.end);
    slots.length = at + 1;
    if (ending) slots.push(plain(here));
    else slots.push({ ...plain(here), fill: true }, { ...plain(here), end: true }, { ...plain(here), silent: true });
  }
  return { ...s, slots };
}

// --- the band -------------------------------------------------------------------------------------------

const bands = new WeakMap<BackingPlan, Map<string, Song>>();
/** The players of one section: a song of one part, to take the tracks and patterns from. */
function playersOf(p: BackingPlan, id: string): Song {
  if (!bands.has(p)) bands.set(p, new Map());
  const made = bands.get(p)!;
  if (!made.has(id)) made.set(id, makeBacking({ ...p, form: id, times: 1, plan: 'stay', build: false, shape: false, ends: false, sections: p.sections.map((x) => ({ id: x.id, name: x.name, chords: 'C' })) }));
  return made.get(id)!;
}

/** What a track does in a bar, or null for nothing. Bars in a row that do the same share a clip. */
function role(track: number, s: Slot): string | null {
  if (s.silent) return null;
  if (track === 0) return `${s.id} ${s.level} ${s.end ? 'hit' : s.intro === 1 ? 'time' : s.fill ? 'fill' : 'groove'}`;
  if (s.intro === 1 && track === 1) return null;
  if (track > 2 && (s.intro || (!s.level && !s.end))) return null;
  return `${s.id} ${s.end ? 'end' : s.level}`;
}

/** The band playing these bars. Track ids stay the same from song to song, so nothing cuts out. */
function build(p: BackingPlan, slots: Slot[], chordsIn: (bar: number, bars: number) => ChordAt[], keep: boolean): Song {
  const first = playersOf(p, slots[0].id);
  const len = barLen(meterOf(p));
  const s: Song = { ...structuredClone(first), id: 'live-draft', library: true, bars: slots.length, sections: [], keys: [], patterns: {} };
  s.tracks.forEach((t, i) => {
    t.id = `live-${i}`;
    t.clips = [];
    for (let from = 0, to = 0; from < slots.length; from = to) {
      const does = role(i, slots[from]);
      while (to < slots.length && role(i, slots[to]) === does) to++;
      if (does == null) continue;
      const slot = slots[from];
      const mine = playersOf(p, slot.id);
      const from0 = mine.patterns[mine.tracks[i].clips[0].pattern];
      const id = `live-${i} ${does}${keep && i === 2 ? from : ''}`;
      const name = p.sections.length > 1 ? `${from0.name}, ${p.sections.find((x) => x.id === slot.id)?.name}` : from0.name;
      let x: Pattern = { ...from0, id, name };
      if (x.type === 'beat') {
        const only = does.split(' ')[2];
        const fills = x.fills ?? 8;
        x = { ...x, fills: slot.level === 2 && fills ? Math.max(2, Math.min(fills, 8) / 2) : fills, ...(only !== 'groove' && { only: only as BeatOnly }), ...(keep && { open: true }) };
      } else if (x.type === 'chords') x = { ...x, len: (to - from) * len, chords: chordsIn(from, to - from), ...(slot.end && { rhythm: 'sustain' }) };
      else if (x.type === 'follow') x = { ...x, harmony: 'live-2', ...(i === 1 && { lock: 'live-0' }), ...(slot.end && (i === 1 ? { style: 'sub', seed: 0 } : { role: 'chords' as const, style: 'sustain', gaps: undefined })) };
      s.patterns[id] = x;
      t.clips.push({ id: `live-${i}-${from}`, at: from * len, dur: (to - from) * len, pattern: id, ...(slot.level !== 1 && !slot.end && { level: slot.level }) });
    }
  });
  return s;
}

/** The next eight bars, as a loop: a bar that has been comes round again as the one eight bars on. */
export function bandSong(p: BackingPlan, show: Show, sym: string): Song {
  const slots: Slot[] = [];
  for (let n = show.bar; n < show.bar + LIVE_BARS; n++) slots[n % LIVE_BARS] = slotAt(show, n);
  return build(p, slots, () => [{ at: 0, sym }], false);
}
/** The same song on another chord. */
export const onChord = (s: Song, sym: string): Song => ({
  ...s, patterns: Object.fromEntries(Object.entries(s.patterns).map(([id, p]) => [id, p.type === 'chords' ? { ...p, chords: [{ at: 0, sym }] } : p])),
});

// --- keeping what was played ------------------------------------------------------------------------------

/** `at` is in bars from the start: 2.5 is halfway the third bar. */
export interface Take { slots: Slot[]; chords: { at: number; sym: string }[]; notes: { at: number; dur: number; pitch: number; vel: number }[] }

/** Where a note was meant, before the song's swing moved it. Swing is added again when the song plays. */
export function unswing(tick: number, swing: number, m: Meter): number {
  if (!swing || m.den > 4) return tick;
  const q = Math.floor(tick / PPQ) * PPQ;
  const p = (tick - q) / PPQ;
  const mid = 0.5 + swing / 2;
  return q + PPQ * (p < mid ? (p / mid) * 0.5 : 0.5 + ((p - mid) / (1 - mid)) * 0.5);
}

/** A take as a song you can edit: chords on the nearest beat, the band as recipes, and your own notes as you played them. */
export function takeSong(p: BackingPlan, take: Take, voice: string): Song {
  const m = meterOf(p);
  const len = barLen(m);
  const beats = new Map<number, string>();
  for (const c of take.chords) beats.set(Math.round(c.at * m.num), c.sym); // two on one beat: the last one counts
  const all = [...beats].sort((a, b) => a[0] - b[0]);
  const slots = take.slots.filter((x) => !x.silent);
  const s = build(p, slots, (bar, n) => {
    const from = bar * m.num;
    const before = all.filter(([b]) => b <= from).pop()?.[1] ?? REST;
    return [{ at: 0, sym: before }, ...all.filter(([b]) => b > from && b < from + n * m.num).map(([b, sym]) => ({ at: Math.round(((b - from) * len) / m.num), sym }))];
  }, true);
  let last = '';
  slots.forEach((x, bar) => {
    const name = x.intro ? 'Intro' : x.end ? 'Ending' : p.sections.find((y) => y.id === x.id)?.name ?? 'Part';
    if (`${name} ${x.id}` !== last) s.sections.push({ bar, name });
    last = `${name} ${x.id}`;
  });
  const end = slots.length * len;
  const notes = take.notes.filter((n) => n.at * len < end).map((n): Note => {
    const at = Math.max(0, Math.round(unswing(n.at * len, p.swing, m)));
    return { at, dur: Math.max(40, Math.min(end - at, Math.round(unswing((n.at + n.dur) * len, p.swing, m)) - at)), pitch: n.pitch, vel: n.vel };
  });
  if (notes.length) {
    s.patterns['live-mine'] = { id: 'live-mine', name: 'What you played', type: 'notes', len: end, notes };
    s.tracks.push(newTrack({ id: 'live-you', name: 'You', instrument: voice || 'piano', color: 7, clips: [{ id: 'live-you-0', at: 0, dur: end, pattern: 'live-mine' }] }));
  }
  const id = newId();
  return { ...JSON.parse(JSON.stringify(s).replaceAll('"live-', `"${id}-`)), id, library: undefined, updated: Date.now() };
}
