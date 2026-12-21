// Song → everything the player and the views need: bars, notes per track, chords, and a time map.
// Generated and follower patterns are resolved here and nowhere else.
import { groupStarts } from '@engine/song/model.js';
import { drumLine, bassLine, compLine, SPARSE } from './groove';
import { voicingNotes } from '@engine/song/generate/comp.js';
import { parseChord, detectChord, findVoicings, planProgression } from '@engine/lib/chords.js';
import { pianoVoicing } from '@engine/lib/piano.js';
import { chordScale } from '@engine/lib/chordscale.js';
import { fingerMelody } from '@engine/lib/fingering.js';
import { PPQ, barLen, type Song, type Meter, type Clip, type Pattern, type Track, type Voicing } from './model';

export interface Bar { index: number; tick: number; len: number; meter: Meter; pulse: number; key: string; scale: string }
export interface Fret { s: number; f: number }
/** `tick` is the written position; `t` includes swing; `sec`/`endSec` are at speed 1. */
export interface PlayNote { tick: number; t: number; dur: number; pitch: number; vel: number; track: number; clip: string; sec: number; endSec: number; gtr?: Fret }
export interface ChordSpan { tick: number; end: number; sym: string; chord: any; exact: boolean; scale?: any }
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
  const up = pc !== ch.rootPc ? 7 : (((fifth - pc) % 12) + 12) % 12;
  const root = (s ? 45 : 40) + f;
  return { notes: [root, root + up, root + 12], frets: [{ s, f }, { s: s + 1, f: f + up - 5 }, { s: s + 2, f: f + 2 }] };
}
/** Third, seventh and one color note, close to where the last chord was. */
function shell(ch: any, last: number[]): number[] {
  const get = (...ends: string[]) => ends.map((e) => ch.tones.find((t: any) => t.token.endsWith(e))?.pc).find((x) => x != null);
  const third = get('3', '4', '2') ?? ch.rootPc;
  const other = get('7', '6') ?? ch.rootPc;
  const color = [get('9', '13', '11'), get('5'), ch.rootPc].find((x) => x != null && x !== third && x !== other);
  const pcs = [...new Set([third, other, color])] as number[];
  let best: number[] = [];
  let cost = Infinity;
  for (let low = 53; low <= 65; low++) {
    if (!pcs.includes(low % 12)) continue;
    const v = pcs.map((p) => low + (((p - low) % 12) + 12) % 12).sort((a, b) => a - b);
    const c = v.reduce((n, p, i) => n + Math.abs(p - (last[i] ?? p)), 0) + Math.abs(v[0] - 58) * 0.4;
    if (c < cost) (cost = c), (best = v);
  }
  return best;
}

// --- compile -----------------------------------------------------------------------------

type Raw = { tick: number; dur: number; pitch: number; vel: number; clip: string; gtr?: Fret };
type Run = { start: number; bars: number; meter: Meter; firstBar: number };
type Hit = { tick: number; dur: number; vel: number; arp: number | null };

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
  function voiced(spans: ChordSpan[], voicing: Voicing, full = false): (ChordSpan & { v: any })[] {
    if (voicing === 'guitar') {
      const big = (v: any) => v.notes.length >= 4 && v.notes[0].midi <= 52;
      const cands = spans.map((s) => { const all = guitarOptions(s.sym); const some = full ? all.filter(big) : all; return some.length ? some : all; });
      const path = cands.length && cands.every((c) => c.length) ? planProgression(cands, {}).path : cands.map((c) => c[0]);
      return spans.map((s, i) => ({ ...s, v: { guitar: path[i], piano: pianoVoicing(s.chord, null) } }));
    }
    if (voicing === 'power') return spans.map((s) => ({ ...s, v: { power: powerChord(s.chord) } }));
    if (voicing === 'shell') {
      let last = [57, 62, 66];
      return spans.map((s) => ({ ...s, v: { shell: (last = shell(s.chord, last)) } }));
    }
    let prev: any = null;
    return spans.map((s) => ({ ...s, v: { piano: (prev = pianoVoicing(s.chord, prev)) } }));
  }

  function playChords(spans: ChordSpan[], hits: Hit[], voicing: Voicing, clip: Clip, octave: number, out: Raw[], full = false) {
    const vs = voiced(spans, voicing, full);
    let k = 0;
    for (const h of hits) {
      while (k < vs.length - 1 && vs[k].end <= h.tick) k++;
      const s = vs[k];
      if (!s || h.tick < s.tick || h.tick >= s.end) continue;
      const dur = Math.min(h.dur, s.end - h.tick);
      const pitches: number[] = s.v.power?.notes ?? s.v.shell ?? voicingNotes(s.v, voicing);
      const frets: Fret[] | undefined = s.v.power && !octave ? s.v.power.frets : voicing === 'guitar' && s.v.guitar && !octave ? s.v.guitar.notes.map((n: any) => ({ s: n.s, f: n.f })) : undefined;
      const add = (i: number, delay = 0) => out.push({ tick: h.tick + delay, dur: Math.max(20, dur - delay), pitch: pitches[i] + octave * 12, vel: h.vel, clip: clip.id, gtr: frets?.[i] });
      if (h.arp != null) add(h.arp % pitches.length);
      else pitches.forEach((_, i) => add(i, voicing === 'guitar' || voicing === 'power' ? i * 5 : 0)); // a light strum
    }
  }

  function compHits(clip: Clip, rhythm: string, spans: ChordSpan[], seed = 0): Hit[] {
    const hits: Hit[] = [];
    for (const r of runs(clip))
      for (let b = 0; b < r.bars; b++)
        for (const h of compLine(r.meter, rhythm, r.firstBar + b, seed)) hits.push({ tick: r.start + b * barLen(r.meter) + h.at, dur: h.dur, vel: h.vel, arp: h.arp });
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

  function follow(p: Extract<Pattern, { type: 'follow' }>, clip: Clip, out: Raw[], full: boolean) {
    const src = source(p.harmony);
    if (!src) return void broken.add(p.id);
    const stop = clip.at + clip.dur;
    if (p.role === 'double') {
      for (const n of notesOf(src)) if (n.tick >= clip.at && n.tick < stop) out.push({ ...n, dur: Math.min(n.dur, stop - n.tick), pitch: n.pitch + p.octave * 12, clip: clip.id, gtr: undefined });
      return;
    }
    const spans = within(harmonyOf(src), clip);
    const rhythm = source(p.rhythmFrom);
    if (p.rhythmFrom != null && !rhythm) broken.add(p.id);
    if (!spans.length) return;
    const hits = rhythm ? onsets(rhythm, clip, p.role) : null;

    if (p.role === 'bass') {
      if (!hits) {
        for (const r of runs(clip)) {
          const rel = spans.filter((s) => s.end > r.start && s.tick < r.start + r.bars * barLen(r.meter)).map((s) => ({ at: Math.max(0, s.tick - r.start), end: s.end - r.start, chord: s.chord }));
          for (const n of bassLine(r.meter, r.bars, rel, p.style, r.firstBar, p.seed)) {
            const tick = r.start + n.at;
            if (tick >= clip.at && tick < stop) out.push({ tick, dur: Math.min(n.dur, stop - tick), pitch: n.pitch + p.octave * 12, vel: n.vel, clip: clip.id });
          }
        }
        return;
      }
      let k = 0;
      let nth = 0;
      for (const h of hits) {
        while (k < spans.length - 1 && spans[k].end <= h.tick) (k++, (nth = 0));
        const c = spans[k].chord;
        const fifth = c.tones.find((t: any) => t.token.endsWith('5'))?.pc ?? (c.rootPc + 7) % 12;
        const pc = p.style === 'root5' && nth % 2 ? fifth : (c.bassPc ?? c.rootPc);
        let pitch = 28 + ((pc - 28 + 120) % 12); // from low E upwards
        if (p.style === 'octaves' && nth % 2) pitch += 12;
        out.push({ tick: h.tick, dur: h.dur, pitch: pitch + p.octave * 12, vel: h.vel, clip: clip.id });
        nth++;
      }
      return;
    }
    if (hits && p.role === 'arp') hits.forEach((h, i) => (h.arp = i));
    const style = p.role === 'arp' && !p.style.startsWith('arp') ? 'arpUp' : p.style;
    playChords(spans, hits ?? compHits(clip, style, spans, p.seed), p.voicing, clip, p.octave, out, full);
  }

  function notesOf(track: Track): Raw[] {
    if (notesMemo.has(track.id)) return notesMemo.get(track.id)!;
    const key = `n:${track.id}`;
    if (busy.has(key)) return flag(track), [];
    busy.add(key);
    const out: Raw[] = [];
    const full = /crunch|drive/.test(track.instrument);
    for (const clip of track.clips) {
      const p = song.patterns[clip.pattern];
      if (!p) continue;
      const stop = clip.at + clip.dur;
      if (p.type === 'notes') loop(p.notes, p.len, clip, (n, tick) => out.push({ tick, dur: Math.min(n.dur, stop - tick), pitch: n.pitch, vel: n.vel, clip: clip.id }));
      else if (p.type === 'beat') {
        for (const r of runs(clip, p.meter))
          for (const h of drumLine(r.meter, p.style, r.bars, r.firstBar, { fills: p.fills ?? 8, busy: p.busy ?? 1, seed: p.seed }, (i) => i === r.bars - 1 || (!p.meter && partStarts.has(r.firstBar + i + 1)))) {
            const tick = r.start + h.at;
            if (tick >= clip.at && tick < stop && DRUM_PITCH[h.voice]) out.push({ tick, dur: 60, pitch: DRUM_PITCH[h.voice], vel: Math.min(127, h.vel), clip: clip.id });
          }
      } else if (p.type === 'chords') {
        const spans = explicit(p, clip);
        playChords(spans, compHits(clip, p.rhythm, spans, p.seed), p.voicing, clip, 0, out, full);
      } else follow(p, clip, out, full);
    }
    out.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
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

  const byTrack = song.tracks.map((tr, ti) =>
    notesOf(tr).map((n): PlayNote => {
      const t = swung(n.tick);
      const e = Math.max(t + 20, swung(n.tick + n.dur));
      return { ...n, t, track: ti, sec: tickToSec(t), endSec: tickToSec(e) };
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
  const chords = [...exact, ...(loose.length ? detectSpans(loose, free) : [])].sort((a, b) => a.tick - b.tick);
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
/** The next chord that isn't the one sounding now. */
export const nextChord = (c: Compiled, tick: number) => { const now = chordAt(c, tick)?.sym; return c.chords.find((s) => s.tick > tick && s.sym !== now) ?? null; };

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
