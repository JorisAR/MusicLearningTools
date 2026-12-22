import { describe, it, expect } from 'vitest';
import { FX, FX_TYPES, RIGS, familyOf, newFx, normalizeFx, randomFx, rigFx, rigOf } from '../src/fx';
import { GENRES, SOUND } from '../src/genres';
import { INSTRUMENTS, KITS } from '../src/audio';
import { compile } from '../src/compile';
import { delaySeconds } from '../src/effects';
import { makeBacking, rollPlan } from '../src/bands';
import { normalizeSong } from '../src/model';

describe('effects', () => {
  it('survive saving, and drop what they don’t know', () => {
    for (const id of Object.keys(RIGS)) expect(normalizeFx(JSON.parse(JSON.stringify(rigFx(id)))), id).toEqual(rigFx(id));
    expect(normalizeFx([{ type: 'nope' }, null, { type: 'drive', p: { kind: 'x', gain: 9, tone: 'a' } }])).toEqual([newFx('drive', { gain: 1 })]);
    expect(normalizeFx('x')).toEqual([]);
  });
  it('rolls valid chains for every instrument', () => {
    for (const i of [...INSTRUMENTS.flatMap((g) => g.ids), ...KITS]) for (let k = 0; k < 20; k++) {
      const fx = randomFx(i);
      expect(fx.length).toBeGreaterThan(0);
      expect(fx.length).toBeLessThan(5);
      expect(normalizeFx(fx)).toEqual(fx);
    }
  });
  it('recognizes an untouched chain', () => {
    const fx = rigFx('metal');
    expect(rigOf(fx)).toBe('metal');
    fx[0].p.gain = 0.1;
    expect(rigOf(fx)).toBe('');
    expect(rigOf(rigFx('metal'))).toBe('metal'); // the original wasn't touched
  });
  it('times echoes to the song', () => {
    expect(delaySeconds('1/8.', 120)).toBeCloseTo(0.375);
    expect(delaySeconds('1/2', 20)).toBeLessThanOrEqual(2.4);
  });
  it('genres only name chains that exist', () => {
    const ids = new Set(GENRES.flatMap((g) => [g.id, ...g.feels.map((f) => f.id)]));
    for (const [id, s] of Object.entries(SOUND)) { expect(ids.has(id), id).toBe(true); for (const r of Object.values(s).flat()) if (r) expect(RIGS).toHaveProperty(r); }
  });
  it('rock always gets distortion, and two heavy guitars go left and right', () => {
    let pairs = 0;
    for (let i = 0; i < 60; i++) {
      const s = normalizeSong(JSON.parse(JSON.stringify(makeBacking(rollPlan({ genre: 'rock', feel: 'metal' })))));
      const heavy = s.tracks.filter((t) => familyOf(t.instrument) === 'heavy');
      for (const t of heavy) expect(t.fx?.[0]).toMatchObject({ type: 'drive', p: { kind: 'metal' } });
      if (heavy.length > 1) { pairs++; expect(heavy.slice(0, 2).map((t) => t.pan)).toEqual([-0.8, 0.8]); expect(heavy[0].fx!.some((f) => f.type === 'wide')).toBe(false); }
    }
    expect(pairs).toBeGreaterThan(5);
    expect(FX_TYPES.every((t) => FX[t].label)).toBe(true);
  });
});

describe('mix', () => {
  it('sets parts by role: chords up, distorted guitars a little more, never past full', async () => {
    const { level } = await import('../src/bands');
    expect(level({ instrument: 'piano', volume: 0.5 })).toBeGreaterThan(0.5);
    expect(level({ instrument: 'driveGuitar', volume: 0.5 })).toBe(0.79);
    expect(level({ instrument: 'organ', volume: 0.9 })).toBe(1);
  });

  it('distorted guitars play full chords low on the neck, and hold their notes in rock rhythms', () => {
    const s = makeBacking({ ...rollPlan({ genre: 'rock', feel: 'classic' }), parts: [{ instrument: 'crunchGuitar', rhythm: 'eighths', voicing: 'guitar', volume: 0.5, seed: 1 }] });
    const c = compile(normalizeSong(s));
    const i = s.tracks.findIndex((t) => t.instrument === 'crunchGuitar');
    const ns = c.byTrack[i];
    const first = ns.filter((n) => n.tick - ns[0].tick < 40); // strummed: each string a little later
    expect(first.length).toBeGreaterThanOrEqual(4);
    expect(Math.min(...first.map((n) => n.pitch))).toBeLessThanOrEqual(52);
    expect(Math.min(...ns.map((n) => n.dur))).toBeGreaterThan(200); // eighths ring for their whole length
  });
});
