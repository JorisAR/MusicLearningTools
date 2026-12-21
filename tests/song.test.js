// Song model, generators, timeline, codec, chord-scale and piano voicing. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeMeter,
  defaultGroups,
  parseGroups,
  barTicks,
  groupStarts,
  parseChordText,
  chordText,
  createSong,
  normalizeSong,
  flatten,
  songLength,
} from '../js/song/model.js';

import { generateBass, BASS_STYLES } from '../js/song/generate/bass.js';

import { parseChord, transposeSymbol } from '../js/lib/chords.js';
import { chordScale } from '../js/lib/chordscale.js';
import { pianoVoicing } from '../js/lib/piano.js';
import { mod12 } from '../js/lib/theory.js';

test('meters: default groupings and tick math', () => {
  assert.deepEqual(defaultGroups(4, 4), [1, 1, 1, 1]);
  assert.deepEqual(defaultGroups(6, 8), [3, 3]);
  assert.deepEqual(defaultGroups(7, 8), [2, 2, 3]);
  assert.deepEqual(defaultGroups(5, 8), [2, 3]);
  assert.deepEqual(defaultGroups(12, 8), [3, 3, 3, 3]);
  assert.equal(barTicks(makeMeter(7, 8)), 7 * 240);
  assert.deepEqual(groupStarts(makeMeter(7, 8)), [0, 480, 960]);
  assert.deepEqual(parseGroups('3+2', 5), [3, 2]);
  assert.equal(parseGroups('3+3', 5), null);
});

test('quick chord entry round-trips', () => {
  const m = makeMeter(4, 4);
  const { chords, bars } = parseChordText('Dm9 G13 | Cmaj9 | % | . ', m);
  assert.equal(bars, 4);
  assert.deepEqual(
    chords.map((c) => [c.at, c.sym]),
    [
      [0, 'Dm9'],
      [960, 'G13'],
      [1920, 'Cmaj9'],
      [3840, 'Cmaj9'],
    ],
  );
  const sec = { bars, meter: m, chords };
  assert.equal(chordText(sec), 'Dm9 . G13 . | Cmaj9 . . . | Cmaj9 . . . | -');
  // The explicit form parses back to the same chords.
  assert.deepEqual(parseChordText(chordText(sec), m).chords, chords);
  // Two chords in a 7/8 bar keep their slots.
  const m78 = makeMeter(7, 8);
  assert.deepEqual(
    parseChordText('Dm9 . Ebmaj7', m78).chords.map((c) => c.at),
    [0, 960],
  );
});

test('normalizeSong repairs junk and keeps valid data', () => {
  const s = normalizeSong({ tempo: 9999, sections: [{ name: 'X', meter: { num: 7, den: 8, groups: [9] } }], arrangement: [{ section: 'nope' }] });
  assert.equal(s.tempo, 300);
  assert.deepEqual(s.sections[0].meter.groups, [2, 2, 3]);
  assert.equal(s.arrangement[0].section, s.sections[0].id);
  assert.throws(() => normalizeSong(null));
});

test('bass lines follow the chord roots and stay in range', () => {
  const meter = makeMeter(4, 4);
  const spans = [
    { at: 0, end: 1920, chord: parseChord('Dm9') },
    { at: 1920, end: 3840, chord: parseChord('G13') },
  ];
  for (const style of Object.keys(BASS_STYLES)) {
    const notes = generateBass(meter, 2, spans, style);
    if (style === 'none') continue;
    assert.ok(notes.length, style);
    assert.equal(mod12(notes[0].pitch), 2, `${style} starts on D`);
    const atG = notes.find((n) => n.at === 1920);
    assert.equal(mod12(atG.pitch), 7, `${style} hits G on the change`);
    for (const n of notes) assert.ok(n.pitch >= 28 && n.pitch <= 50);
  }
});

test('chord-scale suggestions', () => {
  const cs = (sym, key = 'C', scale = 'major') => chordScale(parseChord(sym), key, scale).scale;
  assert.equal(cs('Dm9'), 'dorian');
  assert.equal(cs('Em7'), 'phrygian');
  assert.equal(cs('Am7'), 'minor');
  assert.equal(cs('Fmaj7'), 'lydian');
  assert.equal(cs('Cmaj9'), 'major');
  assert.equal(cs('G7'), 'mixolydian');
  assert.equal(cs('G7alt'), 'altered');
  assert.equal(cs('A7b9'), 'dimHalfWhole');
  assert.equal(cs('D7'), 'lydianDominant'); // II7: non-diatonic dominant
  assert.equal(cs('Bm7b5'), 'locrian');
  assert.equal(cs('Cm(maj7)'), 'melodicMinor');
  assert.equal(cs('Dm9', 'D', 'dorian'), 'dorian');
});

test('piano voicings are close and voice-led', () => {
  let prev = null;
  for (const sym of ['Dm9', 'G13', 'Cmaj9']) {
    const v = pianoVoicing(parseChord(sym), prev);
    assert.ok(v.rh[v.rh.length - 1] - v.rh[0] < 12, `${sym} right hand within an octave`);
    assert.equal(mod12(v.lh[0]), parseChord(sym).rootPc);
    if (prev) assert.ok(Math.abs(v.rh[0] - prev.rh[0]) <= 5, `${sym} moves smoothly`);
    prev = v;
  }
  const rootless = pianoVoicing(parseChord('Dm9'), null, { rootless: true });
  assert.ok(!rootless.lh.some((m) => mod12(m) === 2), 'rootless has no root');
});
