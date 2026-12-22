// Scale layouts with the same number of notes on every string. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCALES, KEYS, pitchClass } from '../js/lib/theory.js';
import { perString, TUNINGS } from '../js/lib/guitar.js';

test('per-string shapes climb the scale without gaps and stay playable, in every key', () => {
  let top = 0;
  for (const [id, sc] of Object.entries(SCALES)) for (const key of KEYS) for (let step = 0; step < sc.intervals.length; step++) {
    const count = sc.intervals.length < 6 ? 2 : 3;
    const root = pitchClass(key);
    const shape = perString(root, sc.intervals, step, count);
    const where = `${key} ${id} from step ${step}`;
    assert.equal(shape.length, 6 * count, where);
    assert.equal((shape[0].midi - root - sc.intervals[step]) % 12, 0, where);
    const pcs = sc.intervals.map((i) => (root + i) % 12);
    shape.forEach((n, i) => {
      assert.equal(n.midi, TUNINGS.standard.midi[n.s] + n.f);
      assert.ok(n.f >= 0, where);
      assert.equal(pcs.indexOf(n.midi % 12), (step + i) % sc.intervals.length, where);
    });
    for (let s = 0; s < 6; s++) { const on = shape.filter((n) => n.s === s); assert.ok(on.at(-1).f - on[0].f <= 5, where); }
    top = Math.max(top, ...shape.map((n) => n.f));
  }
  assert.ok(top <= 22, `highest fret ${top}`);
});

test('A minor from its root is the usual three-notes-per-string shape', () => {
  const frets = perString(9, SCALES.minor.intervals, 0, 3).map((n) => n.f);
  assert.deepEqual(frets, [5, 7, 8, 5, 7, 8, 5, 7, 9, 5, 7, 9, 6, 8, 10, 7, 8, 10]);
});
