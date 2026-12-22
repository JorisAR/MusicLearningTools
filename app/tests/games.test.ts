import { describe, it, expect } from 'vitest';
import { MOVES, askChord, askMove, askPhrase, askRhythm, judge, pcsOf, playMove, samePhrase } from '../src/games';

const rng = (n = 1) => () => ((n = (n * 9301 + 49297) % 233280) / 233280);

describe('questions', () => {
  it('asks for chords the app knows', () => {
    const r = rng();
    for (let i = 0; i < 300; i++) expect(pcsOf(askChord(i % 2 > 0, undefined, r)).length).toBeGreaterThan(2);
    expect(pcsOf('Dm7').sort((a, b) => a - b)).toEqual([0, 2, 5, 9]);
  });
  it('makes phrases of the right length that fit the keys on screen', () => {
    const r = rng(5);
    for (let n = 3; n <= 8; n++) for (let i = 0; i < 60; i++) {
      const p = askPhrase(n, r);
      expect(p.length).toBe(n);
      expect(Math.min(...p)).toBeGreaterThanOrEqual(55);
      expect(Math.max(...p)).toBeLessThanOrEqual(81);
    }
    expect(samePhrase([60, 62, 64], [72, 74])).toBe(true);
    expect(samePhrase([60, 62, 64], [60, 74])).toBe(false);
    expect(samePhrase([60, 62], [61, 63])).toBe(false);
  });
  it('gives four different answers, one of them right', () => {
    const r = rng(9);
    for (let i = 0; i < 200; i++) {
      const q = askMove(undefined, r);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options).toContain(q.move);
      expect(q.options.every(Boolean)).toBe(true);
    }
  });
  it('plays the chords their numerals say, in a sensible range', () => {
    expect(playMove('I V vi IV', 0).map((c) => [...new Set(c.map((p) => p % 12))].sort((a, b) => a - b))).toEqual([[0, 4, 7], [2, 7, 11], [0, 4, 9], [0, 5, 9]]);
    expect(playMove('i ♭VI', 9)[1].map((p) => p % 12)).toContain(5);
    for (const m of MOVES) for (let k = 0; k < 12; k++) for (const [low, ...up] of playMove(m, k)) {
      expect(low).toBeLessThan(up[0]);
      expect(up[2] - up[0]).toBeLessThan(13);
      expect(up[0]).toBeGreaterThan(50);
    }
  });
  it('makes rhythms worth tapping', () => {
    const r = rng(3);
    for (let i = 0; i < 100; i++) { const h = askRhythm(i % 2 > 0, r); expect(h[0]).toBeLessThan(1); expect(h.every((x, k) => x < 4 && (!k || x > h[k - 1]))).toBe(true); }
  });
});

describe('marking taps', () => {
  const want = [0, 0.7, 1.05, 2.1];
  it('leaves out a delay that is the same for every tap', () => {
    const r = judge(want, want.map((x) => x + 0.24));
    expect(r.ok).toBe(true);
    expect(r.off.every((x) => Math.abs(x!) < 0.03)).toBe(true);
  });
  it('counts missed and extra taps', () => {
    expect(judge(want, [0, 0.7, 2.1])).toMatchObject({ ok: false, extra: 0 });
    expect(judge(want, [0, 0.7, 2.1]).off[2]).toBeNull();
    expect(judge(want, [...want, 1.6]).extra).toBe(1);
    expect(judge(want, []).ok).toBe(false);
  });
  it('sees one tap that is off', () => { expect(judge(want, [0, 0.7, 1.25, 2.1]).ok).toBe(false); });
});
