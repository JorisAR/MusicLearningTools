// MIDI file → song: one track and one long clip per part, tempo and meter changes kept.
import { parseMidi } from '@engine/song/midi.js';
import { fromProgram, instrumentLabel } from '../audio';
import { PPQ, newId, newSong, newTrack, meter, barLen, normalizeSong, type Note, type Song } from '../model';

interface Part { name: string; ch: number; program: number; notes: Note[] }

export function midiToSong(buffer: ArrayBuffer, title: string): Song {
  const { ppq, tracks } = parseMidi(buffer);
  const k = PPQ / ppq;
  const parts: Part[] = [];
  const tempos: Song['tempos'] = [];
  const sigs: { at: number; num: number; den: number }[] = [];
  const marks: { at: number; name: string }[] = [];
  // Programs can be set on a different track than the notes, so collect them first.
  const programs = new Map<number, number>();
  for (const t of tracks) for (const e of t.events) if (e.type === 'program' && !programs.has(e.ch)) programs.set(e.ch, e.program);

  for (const t of tracks) {
    const byCh = new Map<number, Part>();
    const open = new Map<string, Note[]>();
    const own = new Map<number, number>();
    for (const e of t.events) {
      const at = Math.round(e.tick * k);
      if (e.type === 'tempo') tempos.push({ at, bpm: Math.round(e.bpm * 100) / 100 });
      else if (e.type === 'timesig') sigs.push({ at, num: e.num, den: e.den });
      else if (e.type === 'marker') marks.push({ at, name: e.text.trim() });
      else if (e.type === 'program') own.has(e.ch) || own.set(e.ch, e.program);
      else if (e.type === 'on') {
        let p = byCh.get(e.ch);
        if (!p) byCh.set(e.ch, (p = { name: t.name.trim(), ch: e.ch, program: own.get(e.ch) ?? programs.get(e.ch) ?? 0, notes: [] }));
        const n: Note = { at, dur: 0, pitch: e.note, vel: e.vel };
        p.notes.push(n);
        const key = `${e.ch}:${e.note}`;
        open.set(key, [...(open.get(key) ?? []), n]);
      } else if (e.type === 'off') {
        const n = open.get(`${e.ch}:${e.note}`)?.shift();
        if (n) n.dur = Math.max(20, at - n.at);
      }
    }
    for (const p of byCh.values()) {
      for (const n of p.notes) n.dur ||= PPQ;
      parts.push(p);
    }
  }
  if (!parts.length) throw new Error('This MIDI file has no notes in it.');

  // Bars and meter changes. A change that isn't on a bar line takes effect at the next bar.
  const end = parts.reduce((m, p) => p.notes.reduce((x, n) => Math.max(x, n.at + n.dur), m), 0);
  sigs.sort((a, b) => a.at - b.at);
  const meters: Song['meters'] = [];
  const starts: number[] = [];
  let at = 0;
  for (let bar = 0; at < end; bar++) {
    let s = { num: 4, den: 4 };
    for (const x of sigs) if (x.at <= at) s = x;
    const m = meter(s.num, s.den);
    const last = meters[meters.length - 1]?.meter;
    if (!last || last.num !== m.num || last.den !== m.den) meters.push({ bar, meter: m });
    starts.push(at);
    at += barLen(m);
  }
  const barOf = (t: number) => Math.max(0, starts.findLastIndex((s) => s <= t + 10));
  const seen = new Set<number>();
  const sections: Song['sections'] = [];
  for (const m of marks) {
    const bar = barOf(m.at);
    if (!m.name || seen.has(bar)) continue;
    seen.add(bar);
    sections.push({ bar, name: m.name });
  }

  const pitched = parts.filter((p) => p.ch !== 9).flatMap((p) => p.notes);
  const song = newSong({ title, meters, sections, tempos, bars: starts.length, ...findKey(pitched) });
  parts.forEach((p, i) => {
    const drums = p.ch === 9;
    const instrument = drums ? 'drums' : fromProgram(p.program);
    const id = newId();
    const name = p.name || instrumentLabel(instrument);
    p.notes.sort((a, b) => a.at - b.at || a.pitch - b.pitch);
    song.patterns[id] = { id, name, type: 'notes', len: at, notes: p.notes };
    song.tracks.push(newTrack({ name, kind: drums ? 'drums' : 'pitched', instrument, color: i % 8, clips: [{ id: newId(), at: 0, dur: at, pattern: id }] }));
  });
  return normalizeSong(song);
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

/** Best-fitting key (Krumhansl–Schmuckler key profiles, weighted by note length). */
export function findKey(notes: Note[]): { key: string; scale: string } {
  const w = new Array(12).fill(0);
  for (const n of notes) w[n.pitch % 12] += Math.min(n.dur, PPQ * 4);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / 12;
  const mw = mean(w);
  const fit = (p: number[], r: number) => {
    const mp = mean(p);
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < 12; i++) {
      const x = w[(i + r) % 12] - mw;
      const y = p[i] - mp;
      xy += x * y; xx += x * x; yy += y * y;
    }
    return xx ? xy / Math.sqrt(xx * yy) : 0;
  };
  let best = { key: 'C', scale: 'major' };
  let top = 0;
  for (let r = 0; r < 12; r++) {
    const a = fit(MAJOR, r);
    const b = fit(MINOR, r);
    if (a > top) (top = a), (best = { key: MAJOR_KEYS[r], scale: 'major' });
    if (b > top) (top = b), (best = { key: MINOR_KEYS[r], scale: 'minor' });
  }
  return best;
}
