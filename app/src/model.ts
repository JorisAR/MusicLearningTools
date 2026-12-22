// The song document (format v2). Time is in ticks: 480 per quarter note. See docs/design.md.
import { makeMeter, barTicks, uid } from '@engine/song/model.js';

import { normalizeFx, type Fx } from './fx';

export const PPQ = 480;

export interface Meter { num: number; den: number; groups: number[] }
export interface Note { at: number; dur: number; pitch: number; vel: number }
export interface ChordAt { at: number; sym: string }
/** In a chord pattern: the chords rest here, while the bass carries on with the last one. ('N.C.' stops the bass too.) */
export const REST = 'rest';

interface PatternBase { id: string; name: string; len: number }
export interface NotesPattern extends PatternBase { type: 'notes'; notes: Note[] }
export interface ChordsPattern extends PatternBase { type: 'chords'; chords: ChordAt[]; voicing: Voicing; rhythm: string; seed?: number }
export interface BeatPattern extends PatternBase { type: 'beat'; style: string; meter?: Meter | null; fills?: number; busy?: number; seed?: number; only?: BeatOnly; open?: boolean } // a fill every so many bars (0: none); busy 0–2; open: no fill at the end of the clip
/** Just one thing instead of the whole groove. time: hi-hat or ride. fill: every bar ends in a fill. hit: one hit on the first beat. */
export type BeatOnly = 'time' | 'fill' | 'hit';
export interface FollowPattern extends PatternBase {
  type: 'follow';
  harmony: string | null; // track id
  rhythmFrom: string | null; // track id, or null to use `style`
  role: 'bass' | 'chords' | 'arp' | 'double';
  style: string; // bass style for 'bass', comping rhythm for 'chords'
  voicing: Voicing;
  octave: number;
  seed?: number;
  lock?: string; // bass: the drum track whose kick it plays along with
  gaps?: boolean; // chords: play where the track it follows doesn't
  phrases?: boolean; // chords, on an instrument that plays one note at a time: lead from chord to chord
}
export type Pattern = NotesPattern | ChordsPattern | BeatPattern | FollowPattern;
/** power: root and fifth. shell: three notes in the middle. (A pattern's `seed` picks one of its style's variations; 0 is the plain one.) */
export type Voicing = 'piano' | 'rh' | 'guitar' | 'power' | 'shell';

/** How much a player does in a clip: 0 holds back, 2 goes all out. Without it they play the pattern as it is. */
export type Level = 0 | 1 | 2;
export interface Clip { id: string; at: number; dur: number; pattern: string; level?: Level }
export interface Track {
  id: string; name: string; kind: 'pitched' | 'drums'; instrument: string; color: number;
  volume: number; mute: boolean; solo: boolean; clips: Clip[];
  fx?: Fx[]; // effects, in order
  pan?: number; // -1 left to 1 right; without it the instrument picks its own place
}
export interface Song {
  v: 2; id: string; title: string; updated: number; library?: boolean; credit?: string;
  key: string; scale: string; swing: number;
  tempos: { at: number; bpm: number }[];
  meters: { bar: number; meter: Meter }[];
  keys: { bar: number; key: string; scale: string }[]; // key changes; `key` and `scale` hold from bar 0
  sections: { bar: number; name: string }[];
  tracks: Track[];
  patterns: Record<string, Pattern>;
  bars: number; // minimum length in bars
  pocket?: string; // how the band sits around the beat (players.ts); without it, exactly on it
  view?: { lanes?: string[]; focus?: string | null };
}

export const newId = uid as () => string;
export const meter = makeMeter as (num?: number, den?: number, groups?: number[]) => Meter;
export const barLen = barTicks as (m: Meter) => number;
export const unitLen = (m: Meter) => (PPQ * 4) / m.den;

export const TRACK_COLORS = ['#ff806b', '#ffb45c', '#62cfc0', '#79b8ff', '#b49bff', '#f590c0', '#b7d36b', '#e0c79a'];

export function newTrack(p: Partial<Track> = {}): Track {
  return { id: newId(), name: 'Piano', kind: 'pitched', instrument: 'piano', color: 0, volume: 0.8, mute: false, solo: false, clips: [], ...p };
}

export function newSong(p: Partial<Song> = {}): Song {
  return {
    v: 2, id: newId(), title: 'Untitled', updated: Date.now(), key: 'C', scale: 'major', swing: 0,
    tempos: [{ at: 0, bpm: 100 }], meters: [{ bar: 0, meter: meter(4, 4) }], keys: [], sections: [], tracks: [], patterns: {}, bars: 16, ...p,
  };
}

const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v as number)) : d);

/** Validate anything read from a file or storage. Throws if it isn't a song. */
export function normalizeSong(raw: any): Song {
  if (!raw || typeof raw !== 'object' || raw.v !== 2 || !Array.isArray(raw.tracks) || typeof raw.patterns !== 'object') throw new Error('This file is not a song from this app.');
  const patterns: Record<string, Pattern> = {};
  for (const [id, p] of Object.entries<any>(raw.patterns ?? {})) {
    const base = { id, name: String(p.name ?? 'Pattern'), len: Math.max(60, num(p.len, 1920)) };
    if (p.type === 'notes' && Array.isArray(p.notes))
      patterns[id] = { ...base, type: 'notes', notes: p.notes.map((n: any) => ({ at: num(n.at, 0, 0), dur: Math.max(1, num(n.dur, 240)), pitch: num(n.pitch, 60, 0, 127), vel: num(n.vel, 90, 1, 127) })) };
    else if (p.type === 'chords' && Array.isArray(p.chords))
      patterns[id] = { ...base, type: 'chords', chords: p.chords.filter((c: any) => typeof c?.sym === 'string').map((c: any) => ({ at: num(c.at, 0, 0), sym: c.sym })), voicing: p.voicing ?? 'piano', rhythm: p.rhythm ?? 'sustain', seed: num(p.seed, 0, 0) | 0 };
    else if (p.type === 'beat') patterns[id] = { ...base, type: 'beat', style: p.style ?? 'rock', meter: p.meter ? meter(p.meter.num, p.meter.den, p.meter.groups) : null, fills: num(p.fills, 8, 0, 64) | 0, busy: num(p.busy, 1, 0, 2) | 0, seed: num(p.seed, 0, 0) | 0, ...(/^(time|fill|hit)$/.test(p.only) && { only: p.only }), ...(p.open && { open: true }) };
    else if (p.type === 'follow')
      patterns[id] = { ...base, type: 'follow', harmony: p.harmony ?? null, rhythmFrom: p.rhythmFrom ?? null, role: p.role ?? 'bass', style: p.style ?? 'root5', voicing: p.voicing ?? 'piano', octave: num(p.octave, 0, -3, 3), seed: num(p.seed, 0, 0) | 0 , ...(p.lock && { lock: String(p.lock) }), ...(p.gaps && { gaps: true }), ...(p.phrases && { phrases: true }) };
  }
  const tracks = raw.tracks.map((t: any, i: number) =>
    newTrack({
      id: String(t.id ?? newId()), name: String(t.name ?? `Track ${i + 1}`), kind: t.kind === 'drums' ? 'drums' : 'pitched', instrument: t.kind === 'drums' && !String(t.instrument).startsWith('drums') ? 'drums' : String(t.instrument ?? 'piano'),
      color: num(t.color, i) % TRACK_COLORS.length, volume: num(t.volume, 0.8, 0, 1), mute: !!t.mute, solo: !!t.solo,
      ...(t.fx?.length && { fx: normalizeFx(t.fx) }), ...(Number.isFinite(t.pan) && { pan: num(t.pan, 0, -1, 1) }),
      clips: (t.clips ?? []).filter((c: any) => patterns[c.pattern]).map((c: any) => ({ id: String(c.id ?? newId()), at: num(c.at, 0, 0), dur: Math.max(60, num(c.dur, 1920)), pattern: c.pattern, ...((c.level === 0 || c.level === 2) && { level: c.level as Level }) })),
    }),
  );
  const tempos = (raw.tempos ?? []).map((t: any) => ({ at: num(t.at, 0, 0), bpm: num(t.bpm, 100, 5, 500) })).sort((a: any, b: any) => a.at - b.at);
  if (!tempos.length || tempos[0].at > 0) tempos.unshift({ at: 0, bpm: tempos[0]?.bpm ?? 100 });
  const meters = (raw.meters ?? []).map((m: any) => ({ bar: num(m.bar, 0, 0) | 0, meter: meter(m.meter?.num, m.meter?.den, m.meter?.groups) })).sort((a: any, b: any) => a.bar - b.bar);
  if (!meters.length || meters[0].bar > 0) meters.unshift({ bar: 0, meter: meter(4, 4) });
  return newSong({
    id: String(raw.id ?? newId()), title: String(raw.title ?? 'Untitled'), updated: num(raw.updated, Date.now()), credit: raw.credit ? String(raw.credit) : undefined,
    key: String(raw.key ?? 'C'), scale: String(raw.scale ?? 'major'),
    keys: (raw.keys ?? []).filter((k: any) => k?.key).map((k: any) => ({ bar: num(k.bar, 0, 0) | 0, key: String(k.key), scale: String(k.scale ?? 'major') })).sort((a: any, b: any) => a.bar - b.bar),
    swing: num(raw.swing, 0, 0, 0.5), tempos, meters,
    sections: (raw.sections ?? []).map((s: any) => ({ bar: num(s.bar, 0, 0) | 0, name: String(s.name ?? '') })).sort((a: any, b: any) => a.bar - b.bar),
    tracks, patterns, bars: num(raw.bars, 16, 1, 5000) | 0, view: raw.view, ...(raw.pocket && { pocket: String(raw.pocket) }), library: !!raw.library || undefined,
  });
}
