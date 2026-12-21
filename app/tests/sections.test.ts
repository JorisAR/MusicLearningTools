import { describe, it, expect } from 'vitest';
import { compile } from '../src/compile';
import { newSong, newTrack, meter, normalizeSong, type Song } from '../src/model';
import { reshape, slice, setKey, setMeter, setBars, setTempo, copySlice, keyDistance } from '../src/sections';
import { LIBRARY } from '../src/library';

const B = 1920;
/** Eight bars, two sections; one chord clip and one riff run across both, a bass follows. */
function two(): Song {
  return newSong({
    bars: 8, key: 'C', scale: 'major',
    sections: [{ bar: 0, name: 'A' }, { bar: 4, name: 'B' }],
    tracks: [
      newTrack({ id: 'keys', clips: [{ id: 'k', at: 0, dur: B * 8, pattern: 'ch' }] }),
      newTrack({ id: 'bass', clips: [{ id: 'b', at: 0, dur: B * 8, pattern: 'fo' }] }),
      newTrack({ id: 'mel', clips: [{ id: 'm', at: 0, dur: B * 8, pattern: 'riff' }] }),
      newTrack({ id: 'dr', kind: 'drums', clips: [{ id: 'd', at: 0, dur: B * 8, pattern: 'beat' }] }),
    ],
    patterns: {
      ch: { id: 'ch', name: '', type: 'chords', len: B * 3, chords: [{ at: 0, sym: 'C' }, { at: B, sym: 'F' }, { at: B * 2, sym: 'G7' }], voicing: 'piano', rhythm: 'sustain' },
      fo: { id: 'fo', name: '', type: 'follow', len: B, harmony: 'keys', rhythmFrom: null, role: 'bass', style: 'roots', voicing: 'piano', octave: 0 },
      riff: { id: 'riff', name: '', type: 'notes', len: B * 3, notes: [{ at: 0, dur: 400, pitch: 60, vel: 90 }, { at: B * 2, dur: 400, pitch: 67, vel: 90 }] },
      beat: { id: 'beat', name: '', type: 'beat', len: B, style: 'rock' },
    },
  });
}
const chordsOf = (s: Song) => compile(s).chords.map((x) => [x.tick / B, x.sym]);
const pitches = (s: Song, i: number) => compile(s).byTrack[i].map((n) => [n.tick, n.pitch, Math.round(n.dur)]);
const change = (s: Song, fn: (l: ReturnType<typeof slice>) => void) => { reshape(s, fn); return s; };

describe('sections', () => {
  it('taking a song apart and putting it back changes nothing', () => {
    for (const s of [two(), ...LIBRARY.map((x) => normalizeSong(JSON.parse(JSON.stringify(x))))]) {
      const next = change(structuredClone(s), () => {});
      s.tracks.forEach((_, i) => expect(pitches(next, i)).toEqual(pitches(s, i)));
      expect(compile(next).lengthSec).toBeCloseTo(compile(s).lengthSec, 6);
      expect(next.tracks.map((t) => t.clips.length)).toEqual(s.tracks.map((t) => t.clips.length));
      expect(next.sections).toEqual(s.sections);
    }
  });
  it('a new key moves the notes of that section only', () => {
    const s = two();
    const before = chordsOf(s);
    change(s, (l) => setKey(s, l[1], { key: 'D', scale: 'minor' }, true));
    expect(chordsOf(s).slice(0, 4)).toEqual(before.slice(0, 4));
    expect(chordsOf(s).slice(4)).toEqual([[4, 'G'], [5, 'A7'], [6, 'D'], [7, 'G']]);
    const c = compile(s);
    expect([c.bars[3].key, c.bars[4].key, c.bars[4].scale]).toEqual(['C', 'D', 'minor']);
    expect(c.byTrack[1].filter((n) => n.tick === 6 * B).map((n) => n.pitch % 12)).toEqual([2]); // the bass follows
    expect(c.byTrack[2].map((n) => [n.tick / B, n.pitch])).toEqual([[0, 60], [2, 67], [3, 60], [5, 69], [6, 62]]);
  });
  it('a new key can leave the notes alone', () => {
    const s = two();
    const before = [0, 1, 2, 3].map((i) => pitches(s, i));
    change(s, (l) => setKey(s, l[1], { key: 'A', scale: 'minor' }, false));
    expect([0, 1, 2, 3].map((i) => pitches(s, i))).toEqual(before);
    expect(compile(s).bars[5].key).toBe('A');
  });
  it('a new meter keeps chords on their bars and moves what comes after', () => {
    const s = two();
    change(s, (l) => setMeter(s, l[0], meter(7, 8)));
    const c = compile(s);
    expect(c.bars.map((b) => b.len)).toEqual([1680, 1680, 1680, 1680, B, B, B, B]);
    expect(c.chords.map((x) => [c.bars.findIndex((b) => b.tick === x.tick), x.sym])).toEqual([[0, 'C'], [1, 'F'], [2, 'G7'], [3, 'C'], [4, 'F'], [5, 'G7'], [6, 'C'], [7, 'F']]);
    expect(c.sections[1].tick).toBe(1680 * 4);
  });
  it('copies, moves, resizes and removes a section with its music', () => {
    const s = two();
    change(s, (l) => { l.splice(1, 0, { ...copySlice(l[0]), name: 'A 2' }); });
    expect(s.sections).toEqual([{ bar: 0, name: 'A' }, { bar: 4, name: 'A 2' }, { bar: 8, name: 'B' }]);
    expect(chordsOf(s).map((x) => x[1]).join(' ')).toBe('C F G7 C C F G7 C F G7 C F');
    change(s, (l) => { l.splice(0, 0, l.splice(2, 1)[0]); });
    expect(chordsOf(s).map((x) => x[1]).join(' ')).toBe('F G7 C F C F G7 C C F G7 C');
    change(s, (l) => { l.splice(1, 2); });
    expect(chordsOf(s).map((x) => x[1]).join(' ')).toBe('F G7 C F');
    change(s, (l) => setBars(l[0], 6));
    expect(chordsOf(s).map((x) => x[1]).join(' ')).toBe('F G7 C F G7 C');
    const ids = s.tracks.flatMap((t) => t.clips.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('tempo belongs to the section', () => {
    const s = two();
    change(s, (l) => setTempo(l[1], 50));
    expect(s.tempos).toEqual([{ at: 0, bpm: 100 }, { at: B * 4, bpm: 50 }]);
    change(s, (l) => { l.reverse(); });
    expect(s.tempos).toEqual([{ at: 0, bpm: 50 }, { at: B * 4, bpm: 100 }]);
  });
  it('key changes survive saving', () => {
    const s = two();
    change(s, (l) => setKey(s, l[1], { key: 'Eb', scale: 'dorian' }, true));
    expect(normalizeSong(JSON.parse(JSON.stringify(s))).keys).toEqual([{ bar: 4, key: 'Eb', scale: 'dorian' }]);
    expect([keyDistance('C', 'F'), keyDistance('C', 'B'), keyDistance('A', 'C')]).toEqual([5, -1, 3]);
  });
});
