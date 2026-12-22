import { describe, it, expect } from 'vitest';
import { clipTo, passes } from '../src/passes';
import { compile, nextChord } from '../src/compile';
import { makeBacking, rollPlan } from '../src/bands';

describe('a loop on the timeline', () => {
  const loop = { a: 1920, b: 5760 };
  it('comes round again after its end', () => {
    expect(passes(5000, 5000, 11000, loop).map((p) => p.shift)).toEqual([0, 3840, 7680]);
    expect(passes(2000, 1000, 3000, loop).map((p) => p.shift)).toEqual([-3840, 0]);
  });
  it('is just the song when the playhead is elsewhere, or there is none', () => {
    for (const [now, l] of [[0, loop], [5760, loop], [100, null]] as const) expect(passes(now, now, now + 9000, l)).toEqual([{ from: -Infinity, to: Infinity, shift: 0 }]);
  });
  it('cuts notes at its edges', () => {
    const [, p] = passes(5000, 5000, 9000, loop);
    expect(clipTo(p, 5000, 7000)).toEqual([8840, 9600]);
    expect(clipTo(p, 1000, 2500)).toEqual([5760, 6340]);
    expect(clipTo(p, 6000, 6400)).toBeNull();
    expect(clipTo(p, 0, 1930)).toBeNull();
  });
  it('knows the next chord is the first one of the loop', () => {
    const c = compile(makeBacking({ ...rollPlan({ genre: 'rock', feel: 'classic' }), ends: false, shape: false, meter: [4, 4], plan: 'stay', form: 'A', sections: [{ id: 'A', name: 'A', chords: 'C | F | G | Am' }] }));
    expect(nextChord(c, 5000)!.sym).toBe('Am');
    expect(nextChord(c, 5000, loop)).toMatchObject({ sym: 'F', in: 760 });
    expect(nextChord(c, 2000, { a: 1920, b: 3840 })).toBeNull();
  });
});
