// In-browser audio analysis on synthetic signals. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, analysisToSong, trackMelody } from '../js/song/audio-analysis.js';
import { detectPitch, freqToMidi } from '../js/lib/pitch.js';

const SR = 22050;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

function progression(bpm, prog, beatsEach = 4, bars = 4) {
  const beat = 60 / bpm;
  const total = prog.length * beatsEach * (bars / prog.length);
  const x = new Float32Array(Math.ceil(SR * beat * total) + 4096);
  for (let b = 0; b < total; b++) {
    const ch = prog[Math.floor(b / beatsEach) % prog.length];
    const t0 = Math.floor(b * beat * SR);
    for (let i = 0; i < beat * SR; i++) {
      const t = i / SR;
      let v = 0;
      for (const m of ch) v += Math.sin(2 * Math.PI * hz(m) * t) + 0.4 * Math.sin(4 * Math.PI * hz(m) * t);
      x[t0 + i] += 0.12 * Math.exp(-3 * t) * v;
    }
    for (let i = 0; i < 400; i++) x[t0 + i] += (Math.random() - 0.5) * Math.exp(-i / 80);
  }
  return x;
}

test('YIN finds the pitch of harmonic tones', () => {
  for (const m of [40, 45, 57, 69, 81]) {
    const buf = new Float32Array(4096);
    for (let i = 0; i < buf.length; i++) buf[i] = Math.sin((2 * Math.PI * hz(m) * i) / 44100) + 0.5 * Math.sin((4 * Math.PI * hz(m) * i) / 44100);
    assert.equal(Math.round(freqToMidi(detectPitch(buf, 44100).freq)), m);
  }
  assert.equal(detectPitch(new Float32Array(4096), 44100), null);
});

test('tempo, beats and chords from a synthetic progression', async () => {
  const prog = [
    [60, 64, 67],
    [57, 60, 64],
    [53, 57, 60],
    [55, 59, 62, 65],
  ];
  for (const bpm of [92, 128]) {
    const r = await analyse(progression(bpm, prog, 4, 16), SR);
    assert.ok(Math.abs(r.bpm - bpm) < 1.5, `tempo ${r.bpm} vs ${bpm}`);
    assert.deepEqual(
      r.chords.slice(0, 4).map((c) => [c.beat, c.sym]),
      [
        [0, 'C'],
        [4, 'Am'],
        [8, 'F'],
        [12, 'G7'],
      ],
    );
    const song = await analysisToSong(r);
    assert.deepEqual(
      song.sections[0].chords.slice(0, 4).map((c) => c.sym),
      ['C', 'Am', 'F', 'G7'],
    );
  }
});

test('melody tracking of a monophonic line', async () => {
  const y = new Float32Array(SR * 3);
  const line = [
    [0, 0.5, 69],
    [0.5, 0.5, 72],
    [1, 1, 76],
    [2, 0.8, 74],
  ];
  for (const [s, d, m] of line) for (let i = Math.floor(s * SR); i < (s + d) * SR; i++) y[i] = 0.4 * Math.sin((2 * Math.PI * hz(m) * i) / SR);
  const notes = await trackMelody(y, SR);
  assert.deepEqual(
    notes.map((n) => n.midi),
    [69, 72, 76, 74],
  );
});
