import { describe, it, expect } from 'vitest';
import { bandSong, chordOn, cue, heldChord, newShow, onChord, padsFor, slotAt, takeSong, unswing, type Show } from '../src/live';
import { rollPlan, type BackingPlan } from '../src/bands';
import { compile } from '../src/compile';
import { GENRES } from '../src/genres';
import { controlName, onControl, onNote, readMidi } from '../src/midi';
import { tapTempo } from '../src/tap';
import { REST, meter, normalizeSong } from '../src/model';

const C = { key: 'C', scale: 'major' };
const plan: BackingPlan = {
  genre: 'jazz', feel: 'medium', key: 'C', scale: 'major', bpm: 120, swing: 0, meter: [4, 4], drums: { kit: 'drums', style: 'swing', seed: 3, busy: 1, fills: 4 }, bass: { instrument: 'bass', style: 'walking', seed: 4 },
  parts: [{ instrument: 'piano', rhythm: 'jazz', voicing: 'rh', volume: 0.6, seed: 5 }, { instrument: 'vibes', rhythm: 'swells', voicing: 'shell', volume: 0.3, seed: 6 }],
  sections: [{ id: 'A', name: 'Verse', chords: 'C' }, { id: 'B', name: 'Chorus', chords: 'F' }], form: 'AB', times: 2, plan: 'stay', build: true,
};

describe('reading chords from a keyboard', () => {
  it('names what is held, with its bass', () => {
    expect(heldChord([48, 52, 55], C, 'triad', true)).toBe('C');
    expect(heldChord([50, 53, 57, 60], C, 'triad', true)).toBe('Dm7');
    expect(heldChord([52, 55, 60], C, 'triad', true)).toBe('C/E');
    expect(heldChord([48, 55], C, 'triad', true)).toBeNull();
  });
  it('makes a chord of one finger, if you like', () => {
    expect(heldChord([50], C, 'seventh', true)).toBe('Dm7');
    expect(heldChord([50, 62], C, 'triad', true)).toBe('Dm');
    expect(heldChord([50], C, 'seventh', false)).toBeNull();
    expect(chordOn(4, C, 'triad')).toBe('Em');
    expect(chordOn(1, C, 'triad')).toMatch(/^(C#|Db)7$/);
  });
  it('gives seven chords in every key', () => {
    expect(padsFor(C, 'seventh')).toEqual(['Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7b5']);
    for (const scale of ['major', 'dorian', 'mixolydian', 'minor', 'lydian', 'phrygian', 'phrygianDominant', 'harmonicMinor', 'blues']) for (const key of ['Eb', 'F#', 'A']) expect(new Set(padsFor({ key, scale }, 'ninth')).size, scale).toBe(7);
  });
});

const song = (p: BackingPlan, id: string, sym: string) => bandSong(p, newShow(id, 1), sym);
describe('the band', () => {
  it('plays any chord, in every feel, and keeps its tracks', () => {
    let n = 0;
    for (const g of GENRES) for (const f of g.feels) {
      const p = rollPlan({ genre: g.id, feel: f.id }, () => ((n = (n * 9301 + 49297) % 233280) / 233280));
      const a = song(p, p.sections[0].id, 'Dm7');
      const c = compile(a);
      expect(c.broken.size).toBe(0);
      expect(c.bars.length).toBe(8);
      expect(new Set(c.chords.map((x) => x.sym)), f.id).toEqual(new Set(['Dm7']));
      const last = song(p, p.sections[p.sections.length - 1].id, 'G7');
      expect(last.tracks.map((t) => t.id)).toEqual(a.tracks.map((t) => t.id));
      // A fill, the end and an intro work with every groove.
      const [len, drums] = [c.bars[0].len, (s: Show) => compile(bandSong(p, s, 'C')).byTrack[0]];
      const count = (l: { tick: number }[], bar: number) => l.filter((x) => Math.floor(x.tick / len) === bar).length;
      expect(drums(cue(newShow(p.sections[0].id, 1), { fill: true })).some((x) => x.tick < len && [38, 45, 48].includes(x.pitch)), f.id).toBe(true);
      const intro = compile(bandSong(p, newShow(p.sections[0].id, 1, true), 'C'));
      expect(count(intro.byTrack[1], 0)).toBe(0);
      expect(count(intro.byTrack[1], 1), f.id).toBeGreaterThan(0);
      const end = compile(bandSong(p, cue(newShow(p.sections[0].id, 1), { ending: true }), 'C'));
      expect(count(end.byTrack[0], 2)).toBe(2);
      for (const l of end.byTrack.slice(1)) { expect(count(l, 2), f.id).toBeGreaterThan(0); expect(count(l, 3)).toBe(0); }
    }
  });
  it('changes the notes but not the drums with the chord', () => {
    const a = song(plan, 'A', 'C');
    const [x, y] = [compile(a), compile(onChord(a, 'Ebm7'))];
    expect(y.byTrack[0]).toEqual(x.byTrack[0]);
    expect(y.byTrack[1].map((q) => q.pitch)).not.toEqual(x.byTrack[1].map((q) => q.pitch));
    expect(compile(onChord(a, REST)).byTrack[2]).toHaveLength(0);
  });
  it('plays less when light and more when full', () => {
    const n = (l: 0 | 1 | 2) => compile(bandSong(plan, newShow('A', l), 'C')).byTrack.map((t) => t.length);
    expect(n(0)[3]).toBe(0);
    expect(n(1)[3]).toBeGreaterThan(0);
    expect(n(0)[0]).toBeLessThan(n(2)[0]);
  });
});

describe('cues', () => {
  const show: Show = { bar: 3, slots: [{ id: 'A', level: 1 }] };
  const see = (s: Show, from = 3, n = 5) => Array.from({ length: n }, (_, i) => { const x = slotAt(s, from + i); return x.id + x.level + (x.fill ? 'f' : '') + (x.end ? 'e' : '') + (x.silent ? 's' : ''); }).join(' ');
  it('fills now and changes at the bar line', () => {
    expect(see(cue(show, { fill: true }))).toBe('A1f A1 A1 A1 A1');
    expect(see(cue(show, { section: 'B', fill: true }))).toBe('A1f B1 B1 B1 B1');
    expect(see(cue(show, { section: 'B', fill: true }, true))).toBe('A1 A1f B1 B1 B1');
    expect(see(cue(show, { level: 2 }))).toBe('A1 A2 A2 A2 A2');
    expect(see(cue(cue(show, { section: 'B', fill: false }), { level: 0 }))).toBe('A1 B0 B0 B0 B0');
  });
  it('ends, unless you change your mind', () => {
    const end = cue(show, { ending: true });
    expect(see(end)).toBe('A1 A1f A1e A1s A1');
    expect(see(cue(end, { ending: true }))).toBe('A1 A1 A1 A1 A1');
    expect(see(cue(cue(show, { section: 'B', fill: true }), { section: 'A', fill: true }))).toBe('A1 A1 A1 A1 A1');
  });
  it('comes round the loop at the right place', () => {
    const c = compile(bandSong(plan, cue({ ...show, bar: 7 }, { section: 'B', fill: false }), 'C'));
    expect(c.bars.length).toBe(8);
    expect(bandSong(plan, cue({ ...show, bar: 7 }, { section: 'B', fill: false }), 'C').tracks[2].clips.map((x) => [x.at / 1920, x.dur / 1920, x.pattern.includes('B')])).toEqual([[0, 7, true], [7, 1, false]]);
  });
});

describe('keeping what you played', () => {
  const A = { id: 'A', level: 1 as const }, B = { id: 'B', level: 2 as const };
  const s = takeSong(plan, {
    slots: [{ ...A, intro: 1 }, { ...A, intro: 2, fill: true }, A, { ...A, fill: true }, B, { ...B, fill: true }, { ...B, end: true }, { ...B, silent: true }],
    chords: [{ at: 0, sym: 'C' }, { at: 0.97, sym: 'Am' }, { at: 2.52, sym: 'G7' }, { at: 6.02, sym: 'F' }],
    notes: [{ at: 2, dur: 0.25, pitch: 72, vel: 90 }, { at: 6.5, dur: 3, pitch: 76, vel: 80 }],
  }, 'altoSax');
  const c = compile(s);
  it('keeps the sections, chords and length', () => {
    expect(c.sections.map((x) => [x.name, x.bar])).toEqual([['Intro', 0], ['Verse', 2], ['Chorus', 4], ['Ending', 6]]);
    expect(c.bars.length).toBe(7);
    expect(c.chords.map((x) => [x.sym, x.tick / 1920])).toEqual(expect.arrayContaining([['C', 0], ['Am', 1], ['G7', 2.5], ['G7', 4], ['F', 6]]));
    expect(c.broken.size).toBe(0);
  });
  it('keeps the band as recipes and your notes as notes', () => {
    const types = s.tracks.map((t) => new Set(t.clips.map((x) => s.patterns[x.pattern].type)));
    expect(types.map((x) => [...x].join())).toEqual(['beat', 'follow', 'chords', 'follow', 'notes']);
    expect(s.tracks[4].instrument).toBe('altoSax');
    expect(c.byTrack[4].map((n) => [n.tick / 1920, n.dur / 1920])).toEqual([[2, 0.25], [6.5, 0.5]]);
    expect(JSON.stringify(s)).not.toContain('"live-');
    expect(compile(normalizeSong(JSON.parse(JSON.stringify(s)))).notes.length).toBe(c.notes.length);
  });
  it('takes the swing out again', () => {
    const m = meter(4, 4);
    expect(unswing(0, 0.33, m)).toBe(0);
    expect(Math.round(unswing(480 + 480 * 0.665, 0.33, m))).toBe(720);
  });
});

it('hears the tempo in taps', () => {
  let t = 0;
  const tap = tapTempo(() => t);
  expect(tap()).toBeNull();
  t = 500; expect(tap()).toBe(120);
  t = 9000; expect(tap()).toBeNull();
});

it('keeps keys and pads you use as buttons apart from notes', () => {
  const [notes, codes]: [number[], string[]] = [[], []];
  const a = onNote((n) => notes.push(n.pitch));
  const b = onControl((code) => { codes.push(code); return code === 'note 9 36'; });
  readMidi([0x99, 36, 100, 0x89, 36, 0, 0x90, 60, 90]);
  readMidi([0xb0, 20, 127, 20, 100, 20, 0, 20, 127]);
  a(); b();
  expect(notes).toEqual([60]);
  expect(codes).toEqual(['note 9 36', 'note 0 60', 'cc 0 20', 'cc 0 20']);
  expect([controlName('note 9 36'), controlName('note 0 60'), controlName('cc 0 20')]).toEqual(['Pad 36', 'C4', 'Button 20']);
});

it('reads MIDI bytes: running status, clock in between, and the pedal', () => {
  const got: string[] = [];
  const off = onNote((n) => got.push(`${n.pitch}:${n.vel}`));
  readMidi([0x90, 60, 100, 0xf8, 64, 90, 64, 0]);
  readMidi([0xb0, 64, 127]);
  readMidi([0x80, 60, 0]);
  expect(got).toEqual(['60:100', '64:90', '64:0']);
  readMidi([0xb0, 64, 0]);
  expect(got).toEqual(['60:100', '64:90', '64:0', '60:0']);
  off();
});
