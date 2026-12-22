import { describe, it, expect } from 'vitest';
import { textToChords, chordsToText } from '../src/chordtext';
import { compile } from '../src/compile';
import { makeBacking, rollPlan } from '../src/bands';
import { BASS_STYLES } from '../src/groove';
import { REST, meter } from '../src/model';

const four = (i: number) => ({ at: i * 1920, len: 1920, meter: meter(4, 4) });
const read = (t: string) => textToChords(t, four);

describe('empty bars', () => {
  it('rest, and survive being written out again', () => {
    for (const [text, bars, rests] of [['C | | F', 3, [1920]], ['C | F | |', 3, [3840]], ['| | C', 2, [0]], ['C | . | F', 3, []], ['| C | F |', 2, []], ['C | F |\n| G | Am |', 4, []], ['C | F\nG', 3, []], ['C | F\n\nG', 3, []], ['C |  |\nF', 3, [1920]], ['_ C | F', 2, [0]]] as [string, number, number[]][]) {
      const r = read(text);
      expect([text, r.bars, r.bad]).toEqual([text, bars, []]);
      expect(r.chords.filter((c) => c.sym === REST).map((c) => c.at)).toEqual(rests);
      const again = read(chordsToText(r.chords, Array.from({ length: bars }, (_, i) => four(i))));
      expect(again).toEqual(r);
    }
  });

  const song = (chords: string, style = 'walking') => makeBacking({ ...rollPlan({ genre: 'rock', feel: 'classic' }), meter: [4, 4], swing: 0, ends: false, shape: false, plan: 'stay', form: 'A', build: false, sections: [{ id: 'A', name: 'A', chords }],
    bass: { instrument: 'bass', style, seed: 0 }, parts: [{ instrument: 'piano', rhythm: 'beats', voicing: 'rh', volume: 0.5, seed: 0 }, { instrument: 'organ', rhythm: 'sustain', voicing: 'rh', volume: 0.3, seed: 0 }] });
  const inBar = (chords: string, bar: number, style?: string) => { const c = compile(song(chords, style)); return c.byTrack.map((l) => l.filter((n) => n.tick < (bar + 1) * 1920 && n.tick + n.dur > bar * 1920).length); };

  it('silence the chord parts but not bass and drums', () => {
    const [drums, bass, piano, organ] = inBar('C | | F | G', 1);
    expect(drums).toBeGreaterThan(0);
    expect(bass).toBeGreaterThan(0);
    expect([piano, organ]).toEqual([0, 0]);
    expect(compile(song('C | | F | G')).chords.some((c) => c.tick < 3840 && c.end > 1920)).toBe(false);
  });
  it('are not the same as holding or stopping', () => {
    expect(inBar('C | . | F | G', 1).every((n) => n > 0)).toBe(true);
    const [drums, ...rest] = inBar('C | - | F | G', 1);
    expect(drums).toBeGreaterThan(0);
    expect(rest).toEqual([0, 0, 0]);
    for (const style of Object.keys(BASS_STYLES)) expect([style, inBar('C | - | F | G', 1, style)[1]]).toEqual([style, 0]);
  });
});
