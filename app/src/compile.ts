// Song → everything the player and the views need: bars, notes per track, chords, and a time map.
// Generated and follower patterns are resolved here and nowhere else.
import { groupStarts } from '@engine/song/model.js';
import { drumLine, bassLine, chance, compLine, lockToKick, thinned, SPARSE } from './groove';
import { POCKETS, banjoGrip, guideArp, guideNote, inRange, leadIn, onStrings, playable, rangeOf } from './players';
import { isGuitar } from './fx';
import { voicingNotes } from '@engine/song/generate/comp.js';
import { parseChord, detectChord, findVoicings, planProgression, isPower } from '@engine/lib/chords.js';
import { pianoVoicing } from '@engine/lib/piano.js';
import { chordScale } from '@engine/lib/chordscale.js';
import { spellScale } from '@engine/lib/theory.js';
import { fingerMelody } from '@engine/lib/fingering.js';
import { isLooping, passes, type Loop } from './passes';
import { PPQ, REST, barLen, type Song, type Meter, type Clip, type Pattern, type Track, type Voicing } from './model';

export interface Bar { index: number; tick: number; len: number; meter: Meter; pulse: number; key: string; scale: string }
export interface Fret { s: number; f: number }
/** `tick` is the written position; `t` includes swing; `sec`/`endSec` are at speed 1. */
export interface PlayNote { tick: number; t: number; dur: number; pitch: number; vel: number; track: number; clip: string; sec: number; endSec: number; gtr?: Fret; slur?: boolean; palm?: boolean } // slur: joined to the note before. palm: muted with the palm
/** `rest`: chord parts are silent here and the bass carries on with this chord. */
export interface ChordSpan { tick: number; end: number; sym: string; chord: any; exact: boolean; scale?: any; rest?: boolean }
export interface Section { name: string; bar: number; tick: number; end: number }
export interface Compiled {
  song: Song; length: number; lengthSec: number; bars: Bar[]; notes: PlayNote[]; byTrack: PlayNote[][];
  chords: ChordSpan[]; sections: Section[]; broken: Set<string>;
  tickToSec(t: number): number; secToTick(s: number): number;
}

export const DRUM_PITCH: Record<string, number> = { kick: 36, rim: 37, snare: 38, ghost: 40, hat: 42, pedal: 44, hatOpen: 46, crash: 49, ride: 51, bell: 53, tomLow: 45, tomHigh: 48, shaker: 70, clap: 39, tambourine: 54, cowbell: 56, claves: 75, agogo: 67, congaHigh: 63, congaLow: 64 };
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb']);
export const prefersFlats = (k: { key: string; scale: string }) => FLAT_KEYS.has(k.key) || (k.scale === 'minor' && ['D', 'G', 'C'].includes(k.key));

// --- caches for the expensive pure lookups --------------------------------------

const chordCache = new Map<string, any>();
export function chordOf(sym: string): any {
  if (!chordCache.has(sym)) chordCache.set(sym, parseChord(sym));
  return chordCache.get(sym);
}
const detectCache = new Map<string, string | null>();
export function detect(pcs: Iterable<number>, bass: number | null, flats = false): string | null {
  let mask = 0;
  for (const p of pcs) mask |= 1 << p;
  const key = `${mask}:${bass}:${flats}`;
  if (!detectCache.has(key)) {
    const list: number[] = [];
    for (let i = 0; i < 12; i++) if (mask & (1 << i)) list.push(i);
    detectCache.set(key, detectChord(list, bass, flats));
  }
  return detectCache.get(key)!;
}
const guitarCache = new Map<string, any[]>();
export function guitarOptions(sym: string): any[] {
  if (!guitarCache.has(sym)) {
    const c = chordOf(sym);
    let v = findVoicings(c, { bass: 'root', allowOpen: true });
    if (!v.length) v = findVoicings(c, { bass: 'any', allowOpen: true });
    guitarCache.set(sym, v.slice(0, 24));
  }
  return guitarCache.get(sym)!;
}

/** Shapes every guitarist knows. The first list moves up the neck as barre chords, the second only works with open strings. */
const BARRE = new Set('022100 022000 020100 020000 022200 x02220 x02210 x02020 x02010 x02120 x02230 x02200'.split(' '));
const OPEN = new Set('320003 320001 320002 x32010 x32000 x32030 x32310 xx0232 xx0231 xx0212 xx0222 xx0211 xx0233 xx0230 x20003 x21202'.split(' '));
const known = (v: any) => {
  const at = (by: number) => v.frets.map((f: number) => (f < 0 ? 'x' : f - by)).join('');
  return OPEN.has(at(0)) || BARRE.has(at(0)) || (!v.frets.includes(0) && BARRE.has(at(v.minFret)));
};
const strumCache = new Map<string, any[]>();
/** Shapes for strumming: open chords and barre chords over as many strings as they go, low on the neck. */
export function strumOptions(sym: string): any[] {
  if (!strumCache.has(sym)) {
    const c = chordOf(sym);
    const score = (v: any) => {
      const n = v.notes.length;
      const mutes = v.notes[n - 1].s - v.notes[0].s + 1 - n;
      const opens = v.notes.filter((x: any) => x.f === 0).length;
      const missing = c.tones.filter((t: any) => !v.notes.some((x: any) => x.pc === t.pc)).length;
      return (6 - n) * 0.9 + (5 - v.notes[n - 1].s) * 0.6 + mutes * 3 + v.center * 0.45 + (v.maxFret - v.minFret) * 0.4 + missing * 0.5 - opens * 0.25 + (opens && v.maxFret > 4 ? 2.5 : 0) - (known(v) ? 3 : 0);
    };
    const all = findVoicings(c, { bass: 'root', allowOpen: true }).filter((v: any) => v.notes.length >= 4).map((v: any) => ({ ...v, score: score(v) }));
    strumCache.set(sym, all.length ? all.sort((a: any, b: any) => a.score - b.score).slice(0, 12) : guitarOptions(sym));
  }
  return strumCache.get(sym)!;
}

// --- time ----------------------------------------------------------------------------

export function buildBars(song: Song, minTicks = 0): Bar[] {
  const bars: Bar[] = [];
  let tick = 0;
  let pulse = 0;
  for (let i = 0; i < song.bars || tick < minTicks; i++) {
    let m = song.meters[0].meter;
    for (const c of song.meters) if (c.bar <= i) m = c.meter;
    let k = song.key;
    let sc = song.scale;
    for (const c of song.keys) if (c.bar <= i) (k = c.key), (sc = c.scale);
    const len = barLen(m);
    bars.push({ index: i, tick, len, meter: m, pulse, key: k, scale: sc });
    tick += len;
    pulse += m.num;
  }
  return bars;
}

export function barAt(bars: Bar[], tick: number): Bar {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return bars[lo];
}

function timeMap(song: Song) {
  const segs = song.tempos.map((t) => ({ at: t.at, sec: 0, spt: 60 / t.bpm / PPQ }));
  for (let i = 1; i < segs.length; i++) segs[i].sec = segs[i - 1].sec + (segs[i].at - segs[i - 1].at) * segs[i - 1].spt;
  const pick = (key: 'at' | 'sec', v: number) => {
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segs[mid][key] <= v) lo = mid;
      else hi = mid - 1;
    }
    return segs[lo];
  };
  return {
    tickToSec: (t: number) => { const s = pick('at', t); return s.sec + (t - s.at) * s.spt; },
    secToTick: (x: number) => { const s = pick('sec', x); return s.at + (x - s.sec) / s.spt; },
  };
}

// --- harmony ---------------------------------------------------------------------------

/** Name the harmony of a set of notes, one or two chords per bar. */
export function detectSpans(notes: { tick: number; dur: number; pitch: number }[], bars: Bar[], flats?: boolean): ChordSpan[] {
  const out: ChordSpan[] = [];
  const sorted = [...notes].sort((a, b) => a.tick - b.tick);
  const longest = sorted.reduce((m, n) => Math.max(m, n.dur), 0);
  let first = 0;
  let sharp = false;
  const analyse = (from: number, to: number) => {
    while (first < sorted.length && sorted[first].tick + longest <= from) first++;
    const w = new Array(12).fill(0);
    let low = 128;
    for (let i = first; i < sorted.length && sorted[i].tick < to; i++) {
      const n = sorted[i];
      const o = Math.min(to, n.tick + n.dur) - Math.max(from, n.tick);
      if (o <= 0) continue;
      w[n.pitch % 12] += o;
      if (n.pitch < low && o > (to - from) * 0.05) low = n.pitch;
    }
    const total = w.reduce((a, b) => a + b, 0);
    const pcs = w.map((x, i) => (total && x / total >= 0.06 ? i : -1)).filter((i) => i >= 0);
    return { pcs, bass: low < 128 ? low % 12 : null };
  };
  const push = (from: number, to: number, a: { pcs: number[]; bass: number | null }) => {
    if (a.pcs.length < 2) return;
    const sym = detect(a.pcs, a.bass, !sharp);
    if (!sym) return;
    const last = out[out.length - 1];
    if (last && last.sym === sym && last.end === from) last.end = to;
    else out.push({ tick: from, end: to, sym, chord: chordOf(sym), exact: false });
  };
  for (const b of bars) {
    const save = first;
    sharp = !(flats ?? prefersFlats(b));
    const whole = analyse(b.tick, b.tick + b.len);
    const starts: number[] = groupStarts(b.meter);
    if (whole.pcs.length <= 4 || starts.length < 2) push(b.tick, b.tick + b.len, whole);
    else {
      first = save;
      const mid = b.tick + starts[Math.ceil(starts.length / 2)];
      push(b.tick, mid, analyse(b.tick, mid));
      push(mid, b.tick + b.len, analyse(mid, b.tick + b.len));
    }
  }
  return out;
}

/** Root, fifth and octave on the low strings. A chord without a plain fifth keeps its own. */
function powerChord(ch: any): { notes: number[]; frets: Fret[] } {
  const pc = ch.bassPc ?? ch.rootPc;
  const s = (pc + 8) % 12 <= 7 ? 0 : 1; // low E string up to the seventh fret, else the A string
  const f = (pc + (s ? 3 : 8)) % 12;
  const fifth = ch.tones.find((t: any) => t.token.endsWith('5'))?.pc ?? ch.rootPc + 7;
  const has = (by: number) => ch.tones.some((t: any) => t.pc === (pc + by) % 12);
  const up = pc !== ch.rootPc ? (!has(7) && has(5) ? 5 : 7) : (((fifth - pc) % 12) + 12) % 12;
  const root = (s ? 45 : 40) + f;
  return { notes: [root, root + up, root + 12], frets: [{ s, f }, { s: s + 1, f: f + up - 5 }, { s: s + 2, f: f + 2 }] };
}
/** Third, seventh and one color note, close to where the last chord was. */
function shell(ch: any, last: number[], strings = false): number[] {
  const get = (...ends: string[]) => ends.map((e) => ch.tones.find((t: any) => t.token.endsWith(e))?.pc).find((x) => x != null);
  const third = get('3', '4', '2') ?? ch.rootPc;
  const other = get('7', '6') ?? ch.rootPc;
  const color = [get('9', '13', '11'), get('5'), ch.rootPc].find((x) => x != null && x !== third && x !== other);
  const pcs = [...new Set([third, other, color])] as number[];
  let best: number[] = [];
  let cost = Infinity;
  for (let low = 53; low <= 65; low++) {
    if (!pcs.includes(low % 12)) continue;
    let v = pcs.map((p) => low + (((p - low) % 12) + 12) % 12).sort((a, b) => a - b);
    if (strings && !onStrings(v)) { // too close together for a hand on a guitar: spread it out
      const wide = [[v[0] - 12, ...v.slice(1)], [v[0], v[v.length - 1], v[1] + 12], [v[1] - 12, v[0], v[v.length - 1]]].map((x) => [...new Set(x)].sort((a, b) => a - b)).filter((x) => x.length === v.length && x[0] >= 45 && onStrings(x));
      if (!wide.length) continue;
      v = wide[0];
    }
    const c = v.reduce((n, p, i) => n + Math.abs(p - (last[i] ?? p)), 0) + Math.abs(v[0] - 58) * 0.4;
    if (c < cost) (cost = c), (best = v);
  }
  return best;
}

// --- compile -----------------------------------------------------------------------------

type Raw = { tick: number; dur: number; pitch: number; vel: number; clip: string; gtr?: Fret; slur?: boolean; palm?: boolean };
type Run = { start: number; bars: number; meter: Meter; firstBar: number };
type Hit = { tick: number; dur: number; vel: number; arp: number | null; muted?: boolean; low?: 1 | 2; palm?: boolean };

export function compile(song: Song): Compiled {
  let end = 0;
  for (const t of song.tracks) for (const c of t.clips) end = Math.max(end, c.at + c.dur);
  const bars = buildBars(song, end);
  const lastBar = bars[bars.length - 1];
  const length = lastBar.tick + lastBar.len;
  const { tickToSec, secToTick } = timeMap(song);
  const broken = new Set<string>();
  const partStarts = new Set(song.sections.map((s) => s.bar));
  const byId = new Map(song.tracks.map((t) => [t.id, t]));
  const source = (id: string | null) => (id == null ? undefined : byId.get(id));

  const notesMemo = new Map<string, Raw[]>();
  const harmonyMemo = new Map<string, ChordSpan[]>();
  const busy = new Set<string>();
  const flag = (track: Track) => track.clips.forEach((c) => song.patterns[c.pattern]?.type === 'follow' && broken.add(c.pattern));

  /** Bars a generator should fill, grouped into runs of one meter. */
  function runs(clip: Clip, own?: Meter | null): Run[] {
    if (own) return [{ start: clip.at, bars: Math.ceil(clip.dur / barLen(own)), meter: own, firstBar: 0 }];
    const out: Run[] = [];
    for (let i = barAt(bars, clip.at).index; i < bars.length && bars[i].tick < clip.at + clip.dur; i++) {
      const last = out[out.length - 1];
      if (last && JSON.stringify(last.meter) === JSON.stringify(bars[i].meter)) last.bars++;
      else out.push({ start: bars[i].tick, bars: 1, meter: bars[i].meter, firstBar: i });
    }
    return out;
  }

  /** Repeat a pattern's items through its clip. */
  function loop<T extends { at: number }>(items: T[], len: number, clip: Clip, fn: (item: T, tick: number, passEnd: number) => void) {
    for (let base = 0; base < clip.dur; base += len)
      for (const it of items) if (it.at < len && base + it.at < clip.dur) fn(it, clip.at + base + it.at, clip.at + Math.min(clip.dur, base + len));
  }

  function explicit(p: Extract<Pattern, { type: 'chords' }>, clip: Clip): ChordSpan[] {
    const list = [...p.chords].sort((a, b) => a.at - b.at);
    const out: ChordSpan[] = [];
    loop(list, p.len, clip, (c, tick, passEnd) => {
      const chord = chordOf(c.sym);
      const next = list.find((x) => x.at > c.at);
      const stop = next ? Math.min(passEnd, tick - c.at + next.at) : passEnd;
      if (chord) out.push({ tick, end: stop, sym: chord.symbol, chord, exact: true });
      else if (c.sym === REST) {
        const real = list.filter((x) => chordOf(x.sym));
        const last = chordOf((real.findLast((x) => x.at < c.at) ?? real[real.length - 1])?.sym ?? ''); // before the first chord: the one it comes round from
        if (last) out.push({ tick, end: stop, sym: last.symbol, chord: last, exact: true, rest: true });
      }
    });
    return out;
  }

  const within = (spans: ChordSpan[], clip: Clip) =>
    spans.filter((s) => s.end > clip.at && s.tick < clip.at + clip.dur).map((s) => ({ ...s, tick: Math.max(s.tick, clip.at), end: Math.min(s.end, clip.at + clip.dur) }));

  function harmonyOf(track: Track): ChordSpan[] {
    if (harmonyMemo.has(track.id)) return harmonyMemo.get(track.id)!;
    const key = `h:${track.id}`;
    if (busy.has(key)) return flag(track), [];
    if (track.kind === 'drums') return [];
    busy.add(key);
    const out: ChordSpan[] = [];
    const loose = new Set<string>();
    for (const clip of track.clips) {
      const p = song.patterns[clip.pattern];
      if (p?.type === 'chords') out.push(...explicit(p, clip));
      else if (p?.type === 'follow') {
        const src = source(p.harmony);
        if (src) out.push(...within(harmonyOf(src), clip));
      } else if (p?.type === 'notes') loose.add(clip.id);
    }
    if (loose.size) out.push(...detectSpans(notesOf(track).filter((n) => loose.has(n.clip)), bars));
    out.sort((a, b) => a.tick - b.tick);
    busy.delete(key);
    harmonyMemo.set(track.id, out);
    return out;
  }

  /** Attach voicings to chord spans, voice-led from one to the next. */
  /** full: a distorted guitar, which sounds thin on small shapes up the neck, so it plays full chords low down. */
  /** E5 on a guitar is always the power chord shape. */
  const orPower = (s: ChordSpan, v: any) => (isPower(s.chord) ? { power: powerChord(s.chord) } : v);
  function voiced(spans: ChordSpan[], voicing: Voicing, full = false, strummed = false, instrument = 'piano'): (ChordSpan & { v: any })[] {
    if (rangeOf(instrument).voices === 1) {
      let last: number | null = null;
      return spans.map((s) => ({ ...s, v: { one: (last = guideNote(s.chord, last, instrument)), arp: guideArp(s.chord, instrument) } }));
    }
    if (instrument === 'banjo') {
      let last: number[] = [];
      return spans.map((s) => ({ ...s, v: { banjo: (last = banjoGrip(s.chord, last)) } }));
    }
    // Two-handed piano chords don't lie on a guitar.
    if (isGuitar(instrument) && (voicing === 'piano' || voicing === 'rh')) voicing = 'guitar';
    if (voicing === 'guitar') {
      const big = (v: any) => v.notes.length >= 4 && v.notes[0].midi <= 52;
      const cands = spans.map((s) => { if (strummed) return strumOptions(s.sym); const all = guitarOptions(s.sym); const some = full ? all.filter(big) : all; return some.length ? some : all; });
      const path = cands.length && cands.every((c) => c.length) ? planProgression(cands, {}).path : cands.map((c) => c[0]);
      return spans.map((s, i) => ({ ...s, v: isGuitar(instrument) ? orPower(s, { guitar: path[i], piano: pianoVoicing(s.chord, null) }) : { guitar: path[i], piano: pianoVoicing(s.chord, null) } }));
    }
    if (voicing === 'power') return spans.map((s) => ({ ...s, v: { power: powerChord(s.chord) } }));
    if (voicing === 'shell') {
      let last = [57, 62, 66];
      return spans.map((s) => ({ ...s, v: isGuitar(instrument) && isPower(s.chord) ? orPower(s, null) : { shell: (last = shell(s.chord, last, isGuitar(instrument))) } }));
    }
    let prev: any = null;
    return spans.map((s) => ({ ...s, v: { piano: (prev = pianoVoicing(s.chord, prev)) } }));
  }

  /** Long notes on a flute or violin, joined by short runs into the next chord. */
  function playPhrases(spans: ChordSpan[], hits: Hit[], clip: Clip, octave: number, out: Raw[], instrument: string, seed: number) {
    const range = rangeOf(instrument);
    const vs = voiced(spans, 'rh', false, false, instrument);
    const at = (k: number) => inRange(vs[k].v.one + octave * 12, range);
    let k = 0;
    let slur = false;
    hits.forEach((h, i) => {
      while (k < vs.length - 1 && vs[k].end <= h.tick) k++;
      const s = vs[k];
      if (!s || s.rest || h.muted || h.tick < s.tick || h.tick >= s.end) return;
      const dur = Math.min(h.dur, s.end - h.tick);
      const note = (tick: number, len: number, pitch: number, vel: number) => { out.push({ tick, dur: Math.max(20, len), pitch, vel: Math.max(1, Math.min(127, Math.round(vel))), clip: clip.id, ...(slur && { slur }) }); };
      const luck = (salt: number) => chance(Math.floor(h.tick / 240) + (seed | 0), 300 + salt);
      const next = vs[k + 1];
      const joined = next && !next.rest && next.tick === s.end && !(hits[i + 1]?.tick < s.end) && s.end - h.tick - dur <= 240;
      const room = s.end - h.tick;
      const pulse = barAt(bars, h.tick).pulse;
      const step = pulse === 480 || pulse === 960 ? 240 : pulse / 3 >= 120 ? Math.round(pulse / 3) : 240;
      const count = room >= 1440 ? 2 + Math.floor(luck(2) * 2) : room >= 960 ? 1 + Math.floor(luck(2) * 2) : 0;
      const wants = joined && count && luck(3) < (clip.level === 0 ? 0.35 : clip.level === 2 ? 0.9 : 0.7);
      const scale = wants ? chordScale(s.chord, barAt(bars, h.tick).key, barAt(bars, h.tick).scale) : null;
      const run = scale ? leadIn(at(k), at(k + 1), new Set<number>(spellScale(scale.root, scale.scale).keys()), count, luck, instrument) : [];
      if (!run.length) { // hold it, and breathe before the next one
        note(h.tick, dur >= 960 ? Math.min(dur, room - 120) : dur, at(k), h.vel);
        slur = false;
        return;
      }
      const from = s.end - run.length * step;
      note(h.tick, from - h.tick, at(k), h.vel);
      slur = true;
      run.forEach((p, j) => note(from + j * step, step, p, h.vel * (0.84 + 0.05 * j)));
      slur = hits[i + 1]?.tick === s.end;
    });
  }

  function playChords(spans: ChordSpan[], hits: Hit[], voicing: Voicing, clip: Clip, octave: number, out: Raw[], instrument: string, rhythm = '') {
    const full = /crunch|drive/.test(instrument);
    const guitar = isGuitar(instrument);
    const neck = guitar && instrument !== 'banjo';
    const laid = new Map<string, { pitches: number[]; frets?: Fret[] }>();
    // Fingers pluck the strings together. A pick goes across them, down on the beat and up in between.
    const picked = guitar && voicing !== 'power' && (!/nylon|jazz/.test(instrument) || /^(strum|slap|upstroke|boom)/.test(rhythm));
    const vs = voiced(spans, voicing, full, picked && instrument !== 'banjo' && !hits.some((h) => h.arp != null), instrument);
    const open = new Map<number, Raw>(); // strings that ring
    let over = 0; // when the last chord stops
    let k = 0;
    let was = -1;
    for (const h of hits) {
      while (k < vs.length - 1 && vs[k].end <= h.tick) k++;
      const s = vs[k];
      if (!s || s.rest || h.tick < s.tick || h.tick >= s.end) continue;
      if (h.muted && !guitar) continue;
      const dur = Math.min(h.dur, s.end - h.tick);
      const written: number[] = s.v.one != null ? (h.arp != null ? s.v.arp : [s.v.one]) : s.v.banjo ?? s.v.power?.notes ?? s.v.shell ?? voicingNotes(s.v, s.v.guitar && neck ? 'guitar' : voicing);
      let { pitches, frets } = laid.get(`${k} ${written}`) ?? { pitches: [] as number[], frets: undefined as Fret[] | undefined };
      if (!pitches.length) {
        const grip: Fret[] | undefined = s.v.power?.frets ?? (neck && s.v.guitar ? s.v.guitar.notes.map((n: any) => ({ s: n.s, f: n.f })) : undefined);
        if (neck) { // on the strings as written, or an octave away if a hand can still reach it
          const moved = octave ? written.map((x) => x + octave * 12) : written;
          const there = octave || !grip ? onStrings(moved) : null;
          pitches = there ? moved : written;
          frets = there ?? grip ?? onStrings(written) ?? undefined;
        } else {
          pitches = playable(written.map((x) => x + octave * 12), instrument);
          frets = !octave && voicing === 'guitar' && s.v.guitar && pitches.length === written.length ? grip : undefined;
        }
        laid.set(`${k} ${written}`, { pitches, frets });
      }
      const add = (i: number, delay = 0, vel = h.vel, len = dur - delay) => {
        const n: Raw = { tick: h.tick + delay, dur: Math.max(20, len), pitch: pitches[i], vel: Math.max(1, Math.min(127, Math.round(vel))), clip: clip.id, gtr: frets?.[i], ...(h.palm && full && { palm: true }) };
        out.push(n);
        return n;
      };
      if (rangeOf(instrument).voices === 1) { add(h.arp != null ? h.arp % pitches.length : 0); continue; }
      if (!guitar) {
        if (h.arp != null) add(h.arp % pitches.length);
        else if (h.low) add(h.low === 2 && pitches.length > 3 ? 1 : 0);
        else pitches.forEach((_, i) => add(i, voicing === 'guitar' || voicing === 'power' ? i * 5 : 0));
        continue;
      }

      // A string rings until it is played again, the hand stops it, or the chord changes.
      const all = pitches.map((_, i) => i);
      const bar = barAt(bars, h.tick);
      const pos = h.tick - bar.tick;
      const up = picked && h.arp == null && !h.low && Math.round(pos / 120) % (sixteenths(hits, bar) ? 2 : 4) === (sixteenths(hits, bar) ? 1 : 2);
      const luck = (i: number) => 0.94 + 0.12 * chance(h.tick + i, 91);
      let strings = h.arp != null ? [h.arp % all.length] : h.low ? [h.low === 2 && all.length > 3 ? 1 : 0] : all;
      if (h.arp == null && !h.low && picked && all.length > 3) {
        if (h.muted) strings = all.slice(-4);
        else if (up) strings = all.slice(-(all.length > 4 && h.vel > 75 ? 4 : 3));
        else if (/boom/.test(rhythm)) strings = all.slice(1);
      }
      const goesOn = k === was && h.tick - over < 118; // less than a sixteenth of silence
      for (const [i, n] of open) {
        const again = strings.includes(i);
        if (h.arp != null && !again && k === was) continue;
        if (!goesOn && h.arp == null) { open.delete(i); continue; } // it had stopped already
        if (again || h.muted || k !== was) { n.dur = Math.max(20, Math.min(n.dur + 960, h.tick - n.tick)); open.delete(i); }
        else n.dur = Math.min(1920, h.tick + dur - n.tick);
      }
      was = k;
      over = h.tick + h.dur;
      if (h.muted) { strings.forEach((i, j) => add(i, j * 3, h.vel * 0.72 * luck(i), 22)); over = h.tick; continue; }
      if (h.arp != null) { const i = strings[0]; open.set(i, add(i, 0, h.vel * luck(i), Math.min(960, s.end - h.tick, clip.at + clip.dur - h.tick))); continue; }
      // Loud strums are quick, soft ones take their time. In ticks, so slow songs don't get lazier than the player.
      const bpm = (song.tempos.length > 1 ? song.tempos.findLast((x) => x.at <= h.tick) : null)?.bpm ?? song.tempos[0].bpm;
      const ms = !picked ? 2 : voicing === 'shell' ? 5 : Math.max(4, 13 - h.vel / 12);
      const gap = Math.min(36 / Math.max(1, strings.length - 1), (ms / 1000) * (bpm / 60) * PPQ);
      const order = up ? [...strings].reverse() : strings;
      order.forEach((i, j) => {
        // The pick digs in where it starts and loses strength on the way.
        const vel = h.vel * (up ? 0.84 : 1) * (picked ? 1.04 - (0.2 * j) / Math.max(1, order.length) : 1) * luck(i);
        open.set(i, add(i, Math.round(j * gap), vel));
      });
    }
  }
  const fine = new Map<number, boolean>();
  let fineFor: Hit[] | null = null;
  /** Does this bar move in sixteenths? Then the hand goes twice as fast. */
  function sixteenths(hits: Hit[], bar: Bar): boolean {
    if (fineFor !== hits) { fineFor = hits; fine.clear(); }
    if (!fine.has(bar.index)) fine.set(bar.index, hits.some((h) => h.tick >= bar.tick && h.tick < bar.tick + bar.len && Math.round((h.tick - bar.tick) / 120) % 2 === 1));
    return fine.get(bar.index)!;
  }

  function compHits(clip: Clip, rhythm: string, spans: ChordSpan[], seed = 0, skip?: Hit[]): Hit[] {
    const hits: Hit[] = [];
    for (const r of runs(clip))
      for (let b = 0; b < r.bars; b++) {
        const base = r.start + b * barLen(r.meter);
        let line = compLine(r.meter, rhythm, r.firstBar + b, seed);
        if (clip.level === 0) line = thinned(line, r.meter);
        if (skip) { // leave room for the other player, but don't fall silent
          const free = line.filter((h) => !skip.some((x) => Math.abs(x.tick - base - h.at) < 60));
          line = free.length > 1 ? free : line.filter((h, i) => free.includes(h) || i === line.length - 1);
        }
        for (const h of line) hits.push({ tick: r.start + b * barLen(r.meter) + h.at, dur: h.dur, vel: h.vel, arp: h.arp, muted: h.muted, low: h.low, palm: h.palm });
      }
    // Sparse rhythms still sound a chord that starts mid-bar.
    if (SPARSE.has(rhythm))
      for (const s of spans) if (!hits.some((h) => Math.abs(h.tick - s.tick) < 30)) hits.push({ tick: s.tick, dur: s.end - s.tick, vel: 78, arp: null });
    return hits.filter((h) => h.tick >= clip.at && h.tick < clip.at + clip.dur).sort((a, b) => a.tick - b.tick);
  }

  /** When a track plays: what a follower copies when it takes its rhythm from a track. */
  function onsets(track: Track, clip: Clip, role: string): Hit[] {
    let src = notesOf(track).filter((n) => n.tick >= clip.at && n.tick < clip.at + clip.dur);
    if (track.kind === 'drums') {
      const wanted = role === 'bass' ? [35, 36] : [35, 36, 37, 38, 40];
      const some = src.filter((n) => wanted.includes(n.pitch));
      if (some.length) src = some;
    }
    const out: Hit[] = [];
    for (const n of [...src].sort((a, b) => a.tick - b.tick)) {
      const last = out[out.length - 1];
      if (last && n.tick - last.tick < 40) { // one strum or chord counts once
        last.dur = Math.max(last.dur, n.dur);
        last.vel = Math.max(last.vel, n.vel);
      } else out.push({ tick: n.tick, dur: n.dur, vel: n.vel, arp: null });
    }
    out.forEach((h, i) => {
      const gap = (out[i + 1]?.tick ?? clip.at + clip.dur) - h.tick;
      h.dur = track.kind === 'drums' ? Math.max(20, Math.min(gap - 10, PPQ)) : Math.min(h.dur, gap);
    });
    return out;
  }

  function follow(p: Extract<Pattern, { type: 'follow' }>, clip: Clip, out: Raw[], instrument: string) {
    const src = source(p.harmony);
    if (!src) return void broken.add(p.id);
    const stop = clip.at + clip.dur;
    if (p.role === 'double') {
      for (const n of notesOf(src)) if (n.tick >= clip.at && n.tick < stop) out.push({ ...n, dur: Math.min(n.dur, stop - n.tick), pitch: inRange(n.pitch + p.octave * 12, rangeOf(instrument)), clip: clip.id, gtr: undefined });
      return;
    }
    let spans = within(harmonyOf(src), clip);
    // The bass plays through a rest as if the chord before it were held.
    if (p.role === 'bass') spans = spans.reduce<ChordSpan[]>((l, s) => { const last = l[l.length - 1]; if (s.rest && last && last.end === s.tick && last.sym === s.sym) last.end = s.end; else l.push({ ...s }); return l; }, []);
    const rhythm = source(p.rhythmFrom);
    if (p.rhythmFrom != null && !rhythm) broken.add(p.id);
    if (!spans.length) return;
    const hits = rhythm ? onsets(rhythm, clip, p.role) : null;

    if (p.role === 'bass') {
      const silentFrom = (s: ChordSpan) => { let end = s.end; for (const x of spans) if (x.tick === end) end = x.end; return end; };
      const range = rangeOf(instrument);
      const drums = !hits && p.lock ? source(p.lock) : undefined;
      const kicks = drums?.kind === 'drums' ? notesOf(drums).filter((n) => n.pitch === 35 || n.pitch === 36).map((n) => n.tick) : [];
      if (!hits) {
        for (const r of runs(clip)) {
          const rel = spans.filter((s) => s.end > r.start && s.tick < r.start + r.bars * barLen(r.meter)).map((s) => ({ at: Math.max(0, s.tick - r.start), end: s.end - r.start, chord: s.chord }));
          const line = bassLine(r.meter, r.bars, rel, p.style, r.firstBar, p.seed);
          const end = r.start + r.bars * barLen(r.meter);
          for (const n of lockToKick(line, kicks.filter((k) => k >= r.start && k < end).map((k) => k - r.start), p.style, rel.map((x) => x.at))) {
            const tick = r.start + n.at;
            const on = spans.find((s) => tick >= s.tick && tick < s.end); // not every style minds the gaps
            if (on && tick >= clip.at && tick < stop) out.push({ tick, dur: Math.min(n.dur, stop - tick, silentFrom(on) - tick), pitch: inRange(n.pitch + p.octave * 12, range), vel: n.vel, clip: clip.id });
          }
        }
        return;
      }
      let k = 0;
      let nth = 0;
      for (const h of hits) {
        while (k < spans.length - 1 && spans[k].end <= h.tick) (k++, (nth = 0));
        if (h.tick < spans[k].tick || h.tick >= spans[k].end) continue;
        const c = spans[k].chord;
        const fifth = c.tones.find((t: any) => t.token.endsWith('5'))?.pc ?? (c.rootPc + 7) % 12;
        const pc = p.style === 'root5' && nth % 2 ? fifth : (c.bassPc ?? c.rootPc);
        let pitch = 28 + ((pc - 28 + 120) % 12); // from low E upwards
        if (p.style === 'octaves' && nth % 2) pitch += 12;
        out.push({ tick: h.tick, dur: h.dur, pitch: inRange(pitch + p.octave * 12, range), vel: h.vel, clip: clip.id });
        nth++;
      }
      return;
    }
    if (hits && p.role === 'arp') hits.forEach((h, i) => (h.arp = i));
    const style = p.role === 'arp' && !p.style.startsWith('arp') ? 'arpUp' : p.style;
    if (p.phrases && !hits && p.role === 'chords' && rangeOf(instrument).voices === 1) return playPhrases(spans, compHits(clip, style, spans, p.seed), clip, p.octave, out, instrument, p.seed ?? 0);
    playChords(spans, hits ?? compHits(clip, style, spans, p.seed, p.gaps ? onsets(src, clip, 'chords') : undefined), p.voicing, clip, p.octave, out, instrument, hits ? '' : style);
  }

  function notesOf(track: Track): Raw[] {
    if (notesMemo.has(track.id)) return notesMemo.get(track.id)!;
    const key = `n:${track.id}`;
    if (busy.has(key)) return flag(track), [];
    busy.add(key);
    const out: Raw[] = [];
    for (const clip of track.clips) {
      const p = song.patterns[clip.pattern];
      if (!p) continue;
      const stop = clip.at + clip.dur;
      const from = out.length;
      if (p.type === 'notes') loop(p.notes, p.len, clip, (n, tick) => out.push({ tick, dur: Math.min(n.dur, stop - tick), pitch: n.pitch, vel: n.vel, clip: clip.id }));
      else if (p.type === 'beat') {
        for (const r of runs(clip, p.meter))
          for (const h of drumLine(r.meter, p.style, r.bars, r.firstBar, { fills: p.fills ?? 8, busy: p.busy ?? 1, seed: p.seed, only: p.only, level: clip.level }, (i) => !p.open && (i === r.bars - 1 || (!p.meter && partStarts.has(r.firstBar + i + 1))))) {
            const tick = r.start + h.at;
            if (tick >= clip.at && tick < stop && DRUM_PITCH[h.voice]) out.push({ tick, dur: 60, pitch: DRUM_PITCH[h.voice], vel: Math.min(127, h.vel), clip: clip.id });
          }
      } else if (p.type === 'chords') {
        const spans = explicit(p, clip);
        playChords(spans, compHits(clip, p.rhythm, spans, p.seed), p.voicing, clip, 0, out, track.instrument, p.rhythm);
      } else follow(p, clip, out, track.instrument);
      if (clip.level === 0 || clip.level === 2) for (let i = from; i < out.length; i++) out[i].vel = Math.max(1, Math.min(127, Math.round(out[i].vel * (clip.level ? 1.06 : 0.84))));
    }
    out.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
    // One note at a time: what the player did before stops. Your own notes stay as you wrote them.
    if (track.kind !== 'drums' && rangeOf(track.instrument).voices === 1) {
      const mine = new Set(track.clips.filter((c) => song.patterns[c.pattern]?.type === 'notes').map((c) => c.id));
      const line = out.filter((n) => !mine.has(n.clip));
      const gone = new Set<Raw>();
      line.forEach((n, i) => {
        const next = line[i + 1];
        if (!next) return;
        if (next.tick === n.tick) gone.add(n); // the top one is heard
        else n.dur = Math.max(1, Math.min(n.dur, next.tick - n.tick));
      });
      if (gone.size) out.splice(0, out.length, ...out.filter((n) => !gone.has(n)));
    }
    busy.delete(key);
    notesMemo.set(track.id, out);
    return out;
  }

  /** Delay the second half of each quarter note; everything in between stretches to fit. */
  function swung(tick: number) {
    if (!song.swing) return tick;
    const b = barAt(bars, tick);
    if (b.meter.den > 4) return tick;
    const q = b.tick + Math.floor((tick - b.tick) / PPQ) * PPQ;
    const p = (tick - q) / PPQ;
    const mid = 0.5 + song.swing / 2;
    return q + PPQ * (p < 0.5 ? (p / 0.5) * mid : mid + ((p - 0.5) / 0.5) * (1 - mid));
  }

  /** How late this player is with this note, in seconds. Only when it sounds: on the page it stays on the beat. */
  const pocket = POCKETS[song.pocket ?? 'grid'] ?? POCKETS.grid;
  function late(tr: Track, ti: number, n: Raw): number {
    if (pocket === POCKETS.grid || song.patterns[byClip.get(n.clip) ?? '']?.type === 'notes') return 0;
    const drums = tr.kind === 'drums';
    const who = drums ? (n.pitch === 35 || n.pitch === 36 ? 'kick' : /^(37|38|39|40|41|43|45|47|48|50)$/.test(String(n.pitch)) ? 'snare' : 'hat') : isBassTrack(tr) ? 'bass' : 'chords';
    const salt = 200 + ti * 8 + (drums ? ['kick', 'snare', 'hat'].indexOf(who) : 3);
    const slot = Math.floor(n.tick / 40); // the notes of a chord or strum move together
    const wander = (chance(slot, salt) + chance(slot, salt + 97) - 0.5) * pocket.loose * (who === 'kick' ? 0.5 : 1);
    const bpm = (song.tempos.findLast((x) => x.at <= n.tick) ?? song.tempos[0]).bpm;
    return (Math.max(0, pocket[who] + wander) / 1000) * Math.max(0.6, Math.min(1.25, 120 / bpm));
  }
  const byClip = new Map(song.tracks.flatMap((t) => t.clips.map((c) => [c.id, c.pattern] as const)));
  const isBassTrack = (t: Track) => /bass/i.test(t.instrument);

  const byTrack = song.tracks.map((tr, ti) =>
    notesOf(tr).map((n): PlayNote => {
      const t = swung(n.tick);
      const e = Math.max(t + 20, swung(n.tick + n.dur));
      const by = late(tr, ti, n);
      return { tick: n.tick, dur: n.dur, pitch: n.pitch, vel: n.vel, clip: n.clip, gtr: n.gtr, slur: n.slur, palm: n.palm, t, track: ti, sec: tickToSec(t) + by, endSec: tickToSec(e) + by }; // spelled out: a spread takes ten times as long
    }),
  );
  const notes = byTrack.flat().sort((a, b) => a.sec - b.sec || a.pitch - b.pitch);

  // Chord names for the whole song: exact where a chord pattern plays, detected elsewhere.
  const exact: ChordSpan[] = [];
  for (const t of song.tracks)
    for (const c of t.clips) {
      const p = song.patterns[c.pattern];
      if (p?.type !== 'chords') continue;
      const taken = exact.slice(); // an earlier track wins where two overlap
      for (const s of explicit(p, c)) if (!taken.some((x) => x.tick < s.end && x.end > s.tick)) exact.push(s);
    }
  const free = bars.filter((b) => !exact.some((x) => x.tick < b.tick + b.len && x.end > b.tick));
  const loose = free.length ? song.tracks.flatMap((t) => (t.kind === 'drums' ? [] : notesOf(t))) : [];
  // Where the chords rest there is no chord to show, and none to guess from the bass either.
  const chords = [...exact.filter((s) => !s.rest), ...(loose.length ? detectSpans(loose, free) : [])].sort((a, b) => a.tick - b.tick);
  for (const c of chords) {
    const b = barAt(bars, c.tick);
    c.scale = chordScale(c.chord, b.key, b.scale);
  }

  const marks = song.sections.filter((s) => s.bar < bars.length);
  const sections = marks.map((s, i) => ({ name: s.name, bar: s.bar, tick: bars[s.bar].tick, end: marks[i + 1] ? bars[marks[i + 1].bar].tick : length }));

  return { song, length, lengthSec: tickToSec(length), bars, notes, byTrack, chords, sections, broken, tickToSec, secToTick };
}

export function chordAt(c: Compiled, tick: number): ChordSpan | null {
  let found: ChordSpan | null = null;
  for (const s of c.chords) {
    if (s.tick > tick) break;
    found = s;
  }
  return found && tick < found.end ? found : null;
}
/** The next chord that isn't the one sounding now. In a loop that can be one from its start: `in` is how many ticks away it is. */
export function nextChord(c: Compiled, tick: number, loop: Loop | null = null): (ChordSpan & { in: number }) | null {
  const now = chordAt(c, tick)?.sym;
  for (const p of passes(tick, tick, tick + (isLooping(tick, loop) ? loop.b - loop.a : c.length), loop))
    for (const s of c.chords) {
      const at = Math.max(s.tick, p.from) + p.shift;
      if (s.end > p.from && s.tick < p.to && at > tick && s.sym !== now) return { ...s, in: at - tick };
    }
  return null;
}

// --- tablature ---------------------------------------------------------------------------

export interface Tuning { midi: number[]; names: string[] }
export const GUITAR: Tuning = { midi: [40, 45, 50, 55, 59, 64], names: ['E', 'A', 'D', 'G', 'B', 'e'] };
export const BASS: Tuning = { midi: [28, 33, 38, 43], names: ['E', 'A', 'D', 'G'] };

/** String and fret for every note of a track (null when it doesn't fit the instrument). */
export function tabFor(notes: PlayNote[], tuning: Tuning = GUITAR): (Fret | null)[] {
  const out: (Fret | null)[] = notes.map((n) => (tuning === GUITAR && n.gtr) || null);
  const groups: number[][] = [];
  notes.forEach((n, i) => {
    const g = groups[groups.length - 1];
    if (g && n.tick - notes[g[0]].tick < 40) g.push(i);
    else groups.push([i]);
  });
  // Single notes are fingered as one line; chords are placed string by string near it.
  const lead = groups.map((g) => Math.max(...g.map((i) => notes[i].pitch)));
  const line: any[] = groups.some((g) => !out[g[0]]) && lead.length <= 6000 ? fingerMelody(lead, { tuning, maxFret: 17 }) : lead.map(() => null);
  groups.forEach((g, gi) => {
    if (g.every((i) => out[i])) return;
    if (g.length === 1) return void (out[g[0]] = line[gi] && { s: line[gi].s, f: line[gi].f });
    const near = line[gi]?.pos ?? 1;
    const used = new Set<number>();
    for (const i of [...g].sort((a, b) => notes[b].pitch - notes[a].pitch)) {
      let best: Fret | null = null;
      let cost = Infinity;
      tuning.midi.forEach((open, s) => {
        const f = notes[i].pitch - open;
        if (f < 0 || f > 17 || used.has(s)) return;
        const c = (f === 0 ? 0 : Math.abs(f - near)) + (tuning.midi.length - s) * 0.4;
        if (c < cost) (cost = c), (best = { s, f });
      });
      if (best) used.add((best as Fret).s);
      out[i] = best;
    }
  });
  return out;
}
