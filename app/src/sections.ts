// Sections own their bars. To change one, the song is cut into slices, the slices are changed,
// and the song is put back together. Clips that cross a section are cut and rejoined on the way.
import { transposeSymbol } from '@engine/lib/chords.js';
import { pitchClass } from '@engine/lib/theory.js';
import { buildBars, chordOf, prefersFlats } from './compile';
import { barLen, meter as makeMeter, newId, unitLen, type Meter, type Pattern, type Song } from './model';

export interface Key { key: string; scale: string }
interface Piece { track: string; src: string; id: string; at: number; dur: number; phase: number; pattern: string }
export interface Slice {
  name: string | null; // null: bars before the first named section
  bars: { meter: Meter; key: Key }[];
  tempos: { at: number; bpm: number }[]; // relative; the first is always at 0
  pieces: Piece[];
}

export const keyAt = (s: Song, bar: number): Key => {
  let k: Key = { key: s.key, scale: s.scale };
  for (const c of s.keys) if (c.bar <= bar) k = { key: c.key, scale: c.scale };
  return k;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const lenOf = (sl: Slice) => sl.bars.reduce((n, b) => n + barLen(b.meter), 0);

/** Transpose distance between two keys, the short way round. */
export function keyDistance(from: string, to: string): number {
  const d = (pitchClass(to) - pitchClass(from) + 12) % 12;
  return d > 6 ? d - 12 : d;
}

export function slice(s: Song): Slice[] {
  const end = s.tracks.reduce((m, t) => t.clips.reduce((x, c) => Math.max(x, c.at + c.dur), m), 0);
  const bars = buildBars(s, end);
  const marks: { bar: number; name: string | null }[] = s.sections.filter((x) => x.bar < bars.length).sort((a, b) => a.bar - b.bar);
  if (!marks.length || marks[0].bar > 0) marks.unshift({ bar: 0, name: null });
  return marks.map((m, i) => {
    const own = bars.slice(m.bar, marks[i + 1]?.bar);
    const from = own[0].tick;
    const to = own[own.length - 1].tick + own[own.length - 1].len;
    const first = s.tempos.findLast((t) => t.at <= from) ?? s.tempos[0];
    return {
      name: m.name,
      bars: own.map((b) => ({ meter: b.meter, key: { key: b.key, scale: b.scale } })),
      tempos: [{ at: 0, bpm: first.bpm }, ...s.tempos.filter((t) => t.at > from && t.at < to).map((t) => ({ at: t.at - from, bpm: t.bpm }))],
      pieces: s.tracks.flatMap((t) => t.clips.filter((c) => c.at < to && c.at + c.dur > from).map((c) => {
        const a = Math.max(from, c.at);
        return { track: t.id, src: c.id, id: c.id, at: a - from, dur: Math.min(to, c.at + c.dur) - a, phase: a - c.at, pattern: c.pattern };
      })),
    };
  });
}

/** Start a pattern partway through, by turning it round. */
function rotate(s: Song, id: string, phase: number, made: Map<string, string>): string {
  const p = s.patterns[id];
  const cut = phase % p.len;
  if (!cut || (p.type !== 'notes' && p.type !== 'chords')) return id;
  const k = `r:${id}:${cut}`;
  if (made.has(k)) return made.get(k)!;
  const n = newId();
  const turn = <T extends { at: number }>(list: T[]) => list.map((x) => ({ ...x, at: (x.at - cut + p.len) % p.len })).sort((a, b) => a.at - b.at);
  const next = structuredClone(p);
  if (next.type === 'notes') next.notes = turn(next.notes);
  if (next.type === 'chords') {
    // The chord already sounding at the cut starts the new pattern.
    const held = next.chords.filter((c) => c.at < cut).sort((a, b) => a.at - b.at).pop();
    const lands = next.chords.some((c) => c.at === cut);
    next.chords = turn(next.chords);
    if (held && !lands) next.chords.unshift({ at: 0, sym: held.sym });
  }
  s.patterns[n] = { ...next, id: n };
  made.set(k, n);
  return n;
}

export function assemble(s: Song, slices: Slice[]) {
  const made = new Map<string, string>();
  s.sections = [];
  s.meters = [];
  s.keys = [];
  s.tempos = [];
  for (const t of s.tracks) t.clips = [];
  const open = new Map<string, Piece & { start: number }>(); // the last piece on each track, for rejoining
  const taken = new Set<string>();
  let bar = 0;
  let at = 0;
  slices.forEach((sl, i) => {
    if (sl.name != null || i > 0) s.sections.push({ bar, name: sl.name ?? 'Part' });
    sl.bars.forEach((b, k) => {
      if (!same(s.meters[s.meters.length - 1]?.meter, b.meter)) s.meters.push({ bar: bar + k, meter: b.meter });
      const last = s.keys[s.keys.length - 1];
      if (!last || last.key !== b.key.key || last.scale !== b.key.scale) s.keys.push({ bar: bar + k, ...b.key });
    });
    for (const t of sl.tempos) if (s.tempos[s.tempos.length - 1]?.bpm !== t.bpm) s.tempos.push({ at: at + t.at, bpm: t.bpm });
    for (const p of [...sl.pieces].sort((a, b) => a.at - b.at)) {
      const track = s.tracks.find((t) => t.id === p.track);
      if (!track || p.dur < 1) continue;
      const prev = open.get(p.track);
      if (prev && prev.src === p.src && prev.pattern === p.pattern && prev.start + prev.dur === at + p.at && prev.phase + prev.dur === p.phase) {
        prev.dur += p.dur;
        track.clips[track.clips.length - 1].dur = prev.dur;
        continue;
      }
      const id = taken.has(p.id) ? newId() : p.id;
      taken.add(id);
      track.clips.push({ id, at: at + p.at, dur: p.dur, pattern: rotate(s, p.pattern, p.phase, made) });
      open.set(p.track, { ...p, start: at + p.at });
    }
    bar += sl.bars.length;
    at += lenOf(sl);
  });
  s.bars = bar;
  s.key = s.keys[0].key;
  s.scale = s.keys[0].scale;
  s.keys = s.keys.filter((k) => k.bar > 0);
  const used = new Set(s.tracks.flatMap((t) => t.clips.map((c) => c.pattern)));
  for (const id of Object.keys(s.patterns)) if (!used.has(id)) delete s.patterns[id];
}

/** Change slices inside an edit(). */
export function reshape(s: Song, fn: (list: Slice[]) => void) {
  const list = slice(s);
  fn(list);
  if (list.length) assemble(s, list);
}

// --- changes to one slice --------------------------------------------------------------------

/** Swap patterns for changed copies, so other sections that share them stay as they are. */
function remake(s: Song, sl: Slice, fn: (p: Pattern, piece: Piece) => Pattern | null) {
  const made = new Map<string, string>();
  const elsewhere = new Map<string, string>();
  for (const piece of sl.pieces) {
    const from = rotate(s, piece.pattern, piece.phase, elsewhere);
    if (!made.has(from)) {
      const next = fn(structuredClone(s.patterns[from]), piece);
      if (!next) { made.set(from, ''); continue; }
      const id = newId();
      s.patterns[id] = { ...next, id };
      made.set(from, id);
    }
    const to = made.get(from);
    if (to) Object.assign(piece, { pattern: to, phase: 0, src: newId() });
  }
}

export function setKey(s: Song, sl: Slice, key: Key, move: boolean) {
  const by = keyDistance(sl.bars[0].key.key, key.key);
  for (const b of sl.bars) b.key = { ...key };
  if (!move || !by) return;
  const drums = new Set(s.tracks.filter((t) => t.kind === 'drums').map((t) => t.id));
  remake(s, sl, (p, piece) => {
    if (drums.has(piece.track)) return null;
    return shiftPattern(p, by, key) ? p : null;
  });
}
/** Transpose a pattern in place. Followers and beats have nothing of their own to move. */
export function shiftPattern(p: Pattern, by: number, key: Key): boolean {
  if (p.type === 'notes') for (const n of p.notes) n.pitch = Math.max(0, Math.min(127, n.pitch + by));
  else if (p.type === 'chords') for (const c of p.chords) if (chordOf(c.sym)) c.sym = transposeSymbol(c.sym, by, prefersFlats(key));
  else return false;
  return true;
}

export function setMeter(s: Song, sl: Slice, m: Meter) {
  const old = sl.bars.map((b) => b.meter);
  const starts = [0];
  for (const x of old) starts.push(starts[starts.length - 1] + barLen(x));
  const len = barLen(m);
  const unit = unitLen(m);
  // Same bar, and the same place in it as near as the new beats allow.
  const map = (t: number) => {
    let i = starts.findLastIndex((x) => x <= t + 0.5);
    let base = starts[i];
    let was = old[Math.min(i, old.length - 1)];
    if (i >= old.length) { // past the end: carry on in bars of the last meter
      was = old[old.length - 1];
      const more = Math.floor((t - base) / barLen(was));
      base += more * barLen(was);
      i += more;
    }
    return i * len + Math.min(len, Math.round((((t - base) / barLen(was)) * len) / unit) * unit);
  };
  remake(s, sl, (p, piece) => {
    if (p.type !== 'chords') return null; // riffs keep their own length and run across the new bars
    const seen = new Set<number>();
    const zero = map(piece.at);
    p.chords = p.chords.map((c) => ({ ...c, at: map(piece.at + c.at) - zero })).filter((c) => !seen.has(c.at) && seen.add(c.at));
    p.len = Math.max(unit, map(piece.at + p.len) - zero);
    return p;
  });
  for (const p of sl.pieces) {
    const a = map(p.at);
    Object.assign(p, { dur: Math.max(unit, map(p.at + p.dur) - a), at: a });
  }
  sl.tempos = sl.tempos.map((t) => ({ at: map(t.at), bpm: t.bpm }));
  for (const b of sl.bars) b.meter = m;
}

export function setTempo(sl: Slice, bpm: number) {
  const f = bpm / sl.tempos[0].bpm;
  for (const t of sl.tempos) t.bpm = Math.round(t.bpm * f * 100) / 100;
}

/** Make a section longer or shorter. Clips that reach its end stretch along; patterns loop. */
export function setBars(sl: Slice, n: number) {
  const was = lenOf(sl);
  const last = sl.bars[sl.bars.length - 1];
  while (sl.bars.length < n) sl.bars.push({ meter: last.meter, key: { ...last.key } });
  sl.bars.length = Math.max(1, n);
  const now = lenOf(sl);
  for (const p of sl.pieces) p.dur = now > was && p.at + p.dur >= was - 1 ? now - p.at : Math.min(p.dur, now - p.at);
  sl.pieces = sl.pieces.filter((p) => p.dur > 0);
  sl.tempos = sl.tempos.filter((t) => t.at < now);
}

export function copySlice(sl: Slice): Slice {
  const c = structuredClone(sl);
  const ids = new Map<string, string>();
  for (const p of c.pieces) {
    if (!ids.has(p.src)) ids.set(p.src, newId());
    p.src = p.id = ids.get(p.src)!;
  }
  return c;
}

export const emptySlice = (like: Slice, name: string, bars = 8): Slice => {
  const b = like.bars[like.bars.length - 1];
  return { name, bars: Array.from({ length: bars }, () => ({ meter: makeMeter(b.meter.num, b.meter.den, b.meter.groups), key: { ...b.key } })), tempos: [{ at: 0, bpm: like.tempos[like.tempos.length - 1].bpm }], pieces: [] };
};
