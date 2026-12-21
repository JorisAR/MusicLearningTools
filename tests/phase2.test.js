// Phase 2: chord detection, melody fingering, sax, MIDI, voicing locks, section colors. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectChord, parseChord } from '../js/lib/chords.js';
import { fingerMelody } from '../js/lib/fingering.js';
import { toWritten, fingering, noteLabel, WRITTEN_LOW, WRITTEN_HIGH } from '../js/lib/sax.js';
import { songToMidi, midiToSong, parseMidi } from '../js/song/midi.js';

import { createSong, withChord, SECTION_COLORS, normalizeSong } from '../js/song/model.js';

import { TUNINGS } from '../js/lib/guitar.js';

test('detectChord names common chords', () => {
  assert.equal(detectChord([2, 5, 9, 0, 4], 2), 'Dm9');
  assert.equal(detectChord([7, 11, 5, 4], 7), 'G13');
  assert.equal(detectChord([0, 4, 7, 11, 2], 0), 'Cmaj9');
  assert.equal(detectChord([0, 4, 7], 2), 'C/D');
  assert.equal(detectChord([7, 11, 2, 5, 8], 7), 'G7b9');
  assert.equal(detectChord([11, 2, 5, 9], 11), 'Bm7b5');
  assert.equal(detectChord([0]), null);
});

test('melody fingering stays in position and respects a lock', () => {
  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  const f = fingerMelody(scale);
  const positions = new Set(f.map((x) => x.pos));
  assert.equal(positions.size, 1, 'one octave of C major fits one position');
  f.forEach((x, i) => assert.equal(TUNINGS.standard.midi[x.s] + x.f, scale[i]));
  const locked = fingerMelody(scale, { lock: 7 });
  for (const x of locked) assert.ok(x.f === 0 || (x.f >= 6 && x.f <= 11), `fret ${x.f} near position 7`);
  assert.deepEqual(fingerMelody([20, 64]).map((x) => x && x.f), [null, fingerMelody([64])[0].f]);
});

test('sax: transposition and fingerings cover the normal range', () => {
  assert.equal(noteLabel(toWritten(61, 'alto')), 'Bb4'); // concert C#4 → written B♭4 on alto
  assert.equal(toWritten(60, 'tenor'), 74);
  assert.equal(toWritten(60, 'soprano'), 62);
  assert.equal(toWritten(60, 'bari'), 81);
  for (let m = WRITTEN_LOW; m <= WRITTEN_HIGH; m++) assert.ok(Array.isArray(fingering(m)), `fingering for ${noteLabel(m)}`);
  assert.equal(fingering(WRITTEN_HIGH + 1), null);
  assert.deepEqual(fingering(67), ['L1', 'L2', 'L3']); // G
  assert.deepEqual(fingering(79), ['oct', 'L1', 'L2', 'L3']); // high G
});

test('MIDI import detects chords when a file has no chord symbols', () => {
  // Hand-built SMF: one track, Dm7 (D F A C) for a bar, then G7 (G B D F).
  const ev = [];
  const chord = (t, notes) => {
    for (const n of notes) ev.push([t, [0x90, n, 90]]);
    for (const n of notes) ev.push([t + 1920, [0x80, n, 0]]);
  };
  chord(0, [50, 53, 57, 60]);
  chord(1920, [43, 59, 62, 65]);
  ev.sort((a, b) => a[0] - b[0]);
  const body = [];
  let last = 0;
  const vl = (n) => {
    const b = [n & 0x7f];
    while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80);
    return b;
  };
  for (const [t, d] of ev) body.push(...vl(t - last), ...d), (last = t);
  body.push(0, 0xff, 0x2f, 0);
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const bytes = new Uint8Array([...'MThd'].map((c) => c.charCodeAt(0)).concat(u32(6), [0, 0, 0, 1, 1, 224], [...'MTrk'].map((c) => c.charCodeAt(0)), u32(body.length), body));
  const song = midiToSong(bytes);
  assert.deepEqual(
    song.sections[0].chords.map((c) => c.sym),
    ['Dm7', 'G7'],
  );
});

