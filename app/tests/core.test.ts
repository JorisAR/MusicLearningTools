import { describe, it, expect } from 'vitest';
import { compile, chordAt, tabFor, detectSpans, buildBars } from '../src/compile';
import { newSong, newTrack, meter, normalizeSong, type Song } from '../src/model';
import { barHits, accentsOf, type Layer } from '../src/metro';
import { midiToSong, findKey } from '../src/import/midi';
import { LIBRARY } from '../src/library';

const B = 1920;
const lib = (id: string) => LIBRARY.find((s) => s.id === id)!;

function band(follow: object): Song {
  return newSong({
    bars: 4,
    tracks: [
      newTrack({ id: 'keys', clips: [{ id: 'k', at: 0, dur: B * 4, pattern: 'ch' }] }),
      newTrack({ id: 'bass', clips: [{ id: 'b', at: 0, dur: B * 4, pattern: 'fo' }] }),
      newTrack({ id: 'dr', kind: 'drums', clips: [{ id: 'd', at: 0, dur: B * 4, pattern: 'kick' }] }),
    ],
    patterns: {
      ch: { id: 'ch', name: '', type: 'chords', len: B * 2, chords: [{ at: 0, sym: 'Dm7' }, { at: B, sym: 'G7' }], voicing: 'piano', rhythm: 'sustain' },
      fo: { id: 'fo', name: '', type: 'follow', len: B, harmony: 'keys', rhythmFrom: null, role: 'bass', style: 'roots', voicing: 'piano', octave: 0, ...follow },
      kick: { id: 'kick', name: '', type: 'notes', len: B, notes: [{ at: 0, dur: 60, pitch: 36, vel: 100 }, { at: 720, dur: 60, pitch: 36, vel: 100 }, { at: 960, dur: 60, pitch: 38, vel: 100 }] },
    },
  });
}

describe('patterns', () => {
  it('loops chord patterns through their clip', () => {
    const c = compile(band({}));
    expect(c.chords.map((x) => [x.tick / B, x.sym])).toEqual([[0, 'Dm7'], [1, 'G7'], [2, 'Dm7'], [3, 'G7']]);
    expect(chordAt(c, B + 5)!.scale.name).toContain('Mixolydian');
  });
  it('followers take harmony from the source track', () => {
    const c = compile(band({}));
    const at = (t: number) => c.byTrack[1].find((n) => n.tick === t)!.pitch % 12;
    expect([at(0), at(B), at(B * 2)]).toEqual([2, 7, 2]);
  });
  it('followers can take their rhythm from the kick', () => {
    const c = compile(band({ rhythmFrom: 'dr' }));
    expect(c.byTrack[1].filter((n) => n.tick < B).map((n) => n.tick)).toEqual([0, 720]);
  });
  it('doubling copies the notes at another octave', () => {
    const c = compile(band({ role: 'double', octave: 1 }));
    expect(c.byTrack[1].map((n) => n.pitch - 12)).toEqual(c.byTrack[0].map((n) => n.pitch));
  });
  it('a follower that follows itself is flagged and silent', () => {
    for (const role of ['double', 'chords']) {
      const c = compile(band({ harmony: 'bass', role }));
      expect(c.byTrack[1]).toEqual([]);
      expect(c.broken.has('fo')).toBe(true);
    }
  });
  it('a 5-beat pattern drifts across 7/8 bars', () => {
    const starts = compile(lib('lib-seven')).byTrack[0].filter((n) => n.pitch === 64).map((n) => n.tick);
    expect(starts.slice(0, 3)).toEqual([0, 1200, 2400]);
  });
  it('every library song compiles, survives saving, and sounds on every track', () => {
    for (const s of LIBRARY) {
      const c = compile(normalizeSong(JSON.parse(JSON.stringify(s))));
      expect(c.broken.size).toBe(0);
      for (const t of c.byTrack) expect(t.length).toBeGreaterThan(0);
      for (const n of c.notes) expect(Number.isFinite(n.sec) && n.pitch > 0 && n.dur > 0).toBe(true);
    }
  });
});

describe('time', () => {
  it('keeps meter changes by bar', () => {
    const s = newSong({ bars: 4, meters: [{ bar: 0, meter: meter(7, 8) }, { bar: 2, meter: meter(4, 4) }] });
    expect(buildBars(s).map((b) => b.tick)).toEqual([0, 1680, 3360, 5280]);
  });
  it('maps ticks to seconds across tempo changes and back', () => {
    const c = compile(newSong({ tempos: [{ at: 0, bpm: 120 }, { at: 960, bpm: 60 }] }));
    expect(c.tickToSec(960)).toBeCloseTo(1);
    expect(c.tickToSec(1440)).toBeCloseTo(2);
    expect(c.secToTick(2)).toBeCloseTo(1440);
  });
});

describe('metronome', () => {
  const L = (p: Partial<Layer>): Layer => ({ id: 'x', kind: 'main', n: 0, tone: 'click', volume: 1, on: true, ...p });
  it('accents 22/8 by its groups', () => {
    const a = accentsOf(meter(22, 8, [3, 3, 3, 3, 3, 3, 2, 2]));
    expect(a.length).toBe(22);
    expect(a.flatMap((x, i) => (x ? [i] : []))).toEqual([0, 3, 6, 9, 12, 15, 18, 20]);
  });
  it('spreads a polyrhythm evenly over the bar', () => {
    expect(barHits(meter(4, 4), 0, [L({ kind: 'poly', n: 5 })]).map((h) => h.frac)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
  });
  it('carries a polymeter cycle over the bar line', () => {
    const acc = (pulse: number) => barHits(meter(4, 4), pulse, [L({ kind: 'meter', n: 3 })]).map((h) => h.accent);
    expect(acc(0)).toEqual([2, 0, 0, 2]);
    expect(acc(4)).toEqual([0, 0, 2, 0]);
  });
});

describe('detection and tab', () => {
  it('names the opening chords of the Bach prelude', () => {
    const c = compile(lib('lib-prelude'));
    const at = (bar: number) => chordAt(c, bar * B + 10)!.sym;
    expect([at(0), at(1), at(2), at(3)]).toEqual(['C', 'Dm7/C', 'G7/B', 'C']);
  });
  it('finds the key', () => {
    const notes = [57, 59, 60, 62, 64, 65, 68, 69, 57, 64, 60].map((pitch, i) => ({ at: i, dur: pitch === 57 || pitch === 69 ? 900 : 300, pitch, vel: 90 }));
    expect(findKey(notes)).toEqual({ key: 'A', scale: 'minor' });
  });
  it('does not name silence', () => expect(detectSpans([], buildBars(newSong()), false)).toEqual([]));
  it('gives tab positions that sound the right pitch', () => {
    const tuning = [40, 45, 50, 55, 59, 64];
    for (const i of [0, 2]) {
      const notes = compile(lib('lib-tram')).byTrack[i];
      const tab = tabFor(notes);
      expect(tab.filter(Boolean).length).toBeGreaterThan(notes.length * 0.9);
      tab.forEach((f, k) => f && expect(tuning[f.s] + f.f).toBe(notes[k].pitch));
    }
  });
});

describe('MIDI import', () => {
  it('keeps meter, tempo, instrument and notes', () => {
    // One track: 7/8, 120 bpm, finger bass, one quarter-note low E.
    const ev = [0, 0xff, 0x58, 4, 7, 3, 24, 8, 0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0, 0xc0, 33, 0, 0x90, 40, 100, 0x83, 0x60, 0x80, 40, 0, 0, 0xff, 0x2f, 0];
    const txt = (s: string) => [...s].map((c) => c.charCodeAt(0));
    const file = new Uint8Array([...txt('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0, ...txt('MTrk'), 0, 0, 0, ev.length, ...ev]);
    const s = midiToSong(file.buffer, 'x');
    expect(s.meters[0].meter.num).toBe(7);
    expect(s.tempos[0].bpm).toBe(120);
    expect(s.tracks[0].instrument).toBe('fingerBass');
    expect(compile(s).notes).toMatchObject([{ tick: 0, dur: 480, pitch: 40 }]);
  });
});
