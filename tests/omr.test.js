// Experimental OMR on a synthetic, cleanly "engraved" image. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { findStaves, findNoteheads, findBarlines, positionToMidi, readScore } from '../js/song/omr.js';

/** Draw a staff with noteheads into a binary ink map. heads: [{ x, pos, filled, stem }] */
function draw({ width = 900, height = 220, spacing = 12, top = 80, heads = [], bars = [] }) {
  const ink = new Uint8Array(width * height);
  const set = (x, y) => x >= 0 && y >= 0 && x < width && y < height && (ink[Math.round(y) * width + Math.round(x)] = 1);
  for (let l = 0; l < 5; l++) for (let x = 20; x < width - 20; x++) set(x, top + l * spacing);
  // a clef-ish blob at the start
  for (let y = top - 15; y < top + 60; y++) for (let x = 30; x < 42; x++) set(x, y);
  for (const h of heads) {
    const cy = top + (h.pos * spacing) / 2;
    const rx = spacing * 0.65;
    const ry = spacing * 0.45;
    for (let y = -ry; y <= ry; y++)
      for (let x = -rx; x <= rx; x++) {
        const d = (x / rx) ** 2 + (y / ry) ** 2;
        if (h.filled ? d <= 1 : d <= 1 && d >= 0.45) set(h.x + x, cy + y);
      }
    if (h.stem) for (let y = cy - spacing * 3.2; y <= cy; y++) for (let w = 0; w < 2; w++) set(h.x + rx - 1 + w, y);
    if (h.flag) for (let y = cy - spacing * 3.2; y < cy - spacing * 2.4; y++) for (let x = h.x + rx; x < h.x + rx + spacing; x++) set(x, y);
    // ledger lines
    for (let p = -2; p >= h.pos; p -= 2) for (let x = h.x - rx * 1.5; x <= h.x + rx * 1.5; x++) set(x, top + (p * spacing) / 2);
    for (let p = 10; p <= h.pos; p += 2) for (let x = h.x - rx * 1.5; x <= h.x + rx * 1.5; x++) set(x, top + (p * spacing) / 2);
  }
  for (const bx of bars) for (let y = top; y <= top + 4 * spacing; y++) for (let w = 0; w < 2; w++) set(bx + w, y);
  return { ink, width, height };
}

test('staff position → pitch with clefs and key signatures', () => {
  assert.equal(positionToMidi(0), 77); // F5, top line of the treble staff
  assert.equal(positionToMidi(8), 64); // E4, bottom line
  assert.equal(positionToMidi(10), 60); // middle C, one ledger line below
  assert.equal(positionToMidi(0, 'bass'), 57); // A3
  assert.equal(positionToMidi(0, 'treble', 1), 78); // F#5 in G major
  assert.equal(positionToMidi(4, 'treble', -1), 71 - 1); // B♭4 in F major
});

test('finds staves, noteheads, stems and barlines in a synthetic image', () => {
  const heads = [
    { x: 120, pos: 8, filled: true, stem: true }, // E4 quarter
    { x: 180, pos: 6, filled: true, stem: true }, // G4 quarter
    { x: 240, pos: 4, filled: false, stem: true }, // B4 half
    { x: 340, pos: 10, filled: true, stem: true }, // C4 quarter (ledger)
    { x: 400, pos: 3, filled: true, stem: true, flag: true }, // C5 eighth
    { x: 460, pos: 2, filled: false, stem: false }, // D5 whole
  ];
  const img = draw({ heads, bars: [300, 520] });
  const staves = findStaves(img);
  assert.equal(staves.length, 1);
  assert.ok(Math.abs(staves[0].spacing - 12) < 0.6);
  const found = findNoteheads(img, staves[0]);
  assert.deepEqual(
    found.map((h) => h.pos),
    heads.map((h) => h.pos),
  );
  assert.deepEqual(
    found.map((h) => h.filled),
    heads.map((h) => h.filled),
  );
  const bars = findBarlines(img, staves[0]);
  assert.deepEqual(
    bars.map((x) => Math.round(x / 10) * 10),
    [300, 520],
  );
  const { notes } = readScore(img);
  assert.deepEqual(
    notes.map((n) => [n.pitch, n.dur]),
    [
      [64, 480],
      [67, 480],
      [71, 960],
      [60, 480],
      [72, 240],
      [74, 1920],
    ],
  );
});
