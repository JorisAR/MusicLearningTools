import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { compile, chordOf } from '../src/compile';
import { barLen, meter, normalizeSong } from '../src/model';
import { KEY_PLANS, FORMS, arrange, keyOf, newSection, redraw, roundBars, upgradePlan, works, drawPiece, inKey, keyUp, makeBacking, moveText, readChords, rollPlan, type BackingPlan, type Piece } from '../src/bands';
import { GENRES } from '../src/genres';
import { PROGRESSIONS, colorOf, makeChords, progressionText, type Color } from '../src/harmony';
import { DRUM_STYLES, BASS_STYLES, COMP_RHYTHMS, drumLine, bassLine, compLine } from '../src/groove';
import { INSTRUMENTS, KITS } from '../src/audio';
import { SCALES } from '@engine/lib/theory.js';
import table from '../src/sounds.json';

/** Repeatable luck. */
const luck = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffff) / 65536; };
const plan: BackingPlan = {
  genre: 'jazz', feel: 'medium', key: 'Bb', scale: 'major', bpm: 140, swing: 0.3, meter: [4, 4], drums: { kit: 'drums', style: 'swing', seed: 0, busy: 1, fills: 4 }, bass: { instrument: 'bass', style: 'walking', seed: 0 },
  parts: [{ instrument: 'piano', rhythm: 'jazz', voicing: 'rh', volume: 0.6, seed: 0 }], sections: [{ id: 'A', name: 'A', chords: 'Cm9 | F13 | Bbmaj9 | %' }], form: 'A', times: 2, plan: 'stay', build: false,
};

describe('genres', () => {
  it('only name things that exist', () => {
    const sounds = new Set(INSTRUMENTS.flatMap((g) => g.ids));
    for (const g of GENRES) for (const f of g.feels) {
      for (const d of f.drums) expect(DRUM_STYLES, `${f.id} ${d}`).toHaveProperty(d);
      for (const k of f.kit ?? []) expect(KITS).toContain(k);
      for (const b of f.bass) { const [i, st] = b.split(' '); expect(sounds.has(i), b).toBe(true); expect(BASS_STYLES, b).toHaveProperty(st); }
      for (const p of f.lineups.flat()) { const [i, r, v, vol] = p.split(' '); expect(sounds.has(i), p).toBe(true); expect(COMP_RHYTHMS, p).toHaveProperty(r); expect(['piano', 'rh', 'guitar', 'power', 'shell'], p).toContain(v); expect(+vol).toBeGreaterThan(0); }
      for (const c of f.chords) expect(PROGRESSIONS.some((x) => x.id === c), `${f.id} ${c}`).toBe(true);
      for (const m of f.modes) expect(SCALES, m).toHaveProperty(m);
      for (const x of f.forms ?? []) expect(FORMS).toContain(x);
    }
  });
  it('every feel gives playable tracks', () => {
    let n = 7;
    for (const g of GENRES) for (const f of g.feels) for (let i = 0; i < 4; i++) {
      const p = rollPlan({ genre: g.id, feel: f.id }, luck(++n * 7919));
      const what = `${f.id} ${JSON.stringify(p)}`;
      const m = meter(...p.meter);
      for (const x of p.sections) expect(readChords(x.chords, m).bad, what).toEqual([]);
      expect(works(p), what).toBe(true);
      const s = normalizeSong(JSON.parse(JSON.stringify(makeBacking(p))));
      const c = compile(s);
      expect(c.broken.size).toBe(0);
      const intro = c.sections[1].bar;
      expect([2, 4]).toContain(intro);
      expect(c.bars.length).toBe(intro + roundBars(p) * p.times + 1);
      c.byTrack.forEach((t, k) => expect(t.length, `${s.tracks[k].name}: ${what}`).toBeGreaterThan(4));
      const bass = c.byTrack[1].map((x) => x.pitch);
      expect(Math.min(...bass), what).toBeGreaterThanOrEqual(27);
      expect(Math.max(...bass), what).toBeLessThanOrEqual(52);
      expect(c.lengthSec, what).toBeGreaterThan(40);
      expect(c.lengthSec, what).toBeLessThan(420);
    }
  });
  it('are not the same few songs: a hundred draws from one feel all differ', () => {
    const sound = (p: BackingPlan) => {
      const c = compile(makeBacking({ ...p, key: 'C', bpm: 100, times: 1 }));
      return c.byTrack.slice(0, 2).map((t) => t.filter((x) => x.tick < 1920 * 4).map((x) => `${x.tick}:${x.pitch}`).join(' '));
    };
    for (const [genre, feel] of [['rock', 'classic'], ['funk', 'tight'], ['jazz', 'medium'], ['blues', 'texas']]) {
      const all = Array.from({ length: 100 }, (_, i) => rollPlan({ genre, feel }, luck(i * 104729 + 3)));
      const heard = all.map(sound);
      expect(new Set(heard.map((x) => x[0])).size, `${feel} drums`).toBeGreaterThan(60);
      expect(new Set(heard.map((x) => x[1])).size, `${feel} bass`).toBeGreaterThan(60);
    }
  });
});

describe('plans', () => {
  it('the same plan gives the same music', () => {
    const p = rollPlan({ genre: 'fusion' }, luck(5));
    const notes = () => compile(makeBacking(p)).notes.map((n) => [n.tick, n.pitch, n.vel]);
    expect(notes()).toEqual(notes());
  });
  it('draws one piece and leaves the rest', () => {
    const p = rollPlan({ genre: 'soul', feel: 'neosoul' }, luck(11));
    const drums = drawPiece(p, 'drums', luck(12));
    expect({ ...drums, drums: 0 }).toEqual({ ...p, drums: 0 });
    expect(drums.drums).not.toEqual(p.drums);
    const key = drawPiece(p, 'key', luck(13));
    expect(key.key).not.toBe(p.key);
    expect(inKey(key, p.key).sections[0].chords.length).toBeGreaterThan(0);
    const back = (t: string) => t.split(/[\s|]+/).filter(Boolean).map((x) => chordOf(x).rootPc);
    expect(inKey(key, p.key).sections.map((x) => back(x.chords))).toEqual(p.sections.map((x) => back(x.chords)));
  });
  it('holds what you lock', () => {
    const p = rollPlan({ genre: 'blues' }, luck(21));
    for (const hold of [['key'], ['tempo'], ['chords', 'key'], ['drums'], ['bass'], ['parts'], ['feel', 'chords']] as Piece[][]) {
      const q = rollPlan({ from: p, hold }, luck(22));
      if (hold.includes('key')) expect(keyUp(q.key, 0)).toBe(keyUp(p.key, 0));
      if (hold.includes('tempo')) expect(q.bpm).toBe(p.bpm);
      if (hold.includes('drums')) expect(q.drums).toEqual(p.drums);
      if (hold.includes('bass')) expect(q.bass).toEqual(p.bass);
      if (hold.includes('parts')) expect(q.parts).toEqual(p.parts);
      if (hold.includes('feel')) expect(q.feel).toBe(p.feel);
      if (hold.includes('chords')) expect(inKey(q, p.key).sections[0].chords.split(/[\s|]+/).map((x) => chordOf(x).rootPc)).toEqual(p.sections[0].chords.split(/[\s|]+/).map((x) => chordOf(x).rootPc));
      expect(compile(makeBacking(q)).broken.size).toBe(0);
    }
  });
  it('gives each chorus its own key and section', () => {
    const c = compile(makeBacking({ ...plan, times: 12, plan: 'fourth' }));
    expect(c.sections).toHaveLength(12);
    expect(c.sections.map((x) => c.bars[x.bar].key).slice(0, 4)).toEqual(['Bb', 'Eb', 'Ab', 'Db']);
    expect(new Set(c.sections.map((x) => c.bars[x.bar].key)).size).toBe(12);
    expect(c.chords.find((x) => x.tick === c.sections[1].tick)!.sym).toBe('Fm9');
    for (const p of Object.keys(KEY_PLANS)) expect(compile(makeBacking({ ...plan, plan: p })).broken.size).toBe(0);
  });
  it('plays a B part, and lets extras in later', () => {
    const s = makeBacking({ ...plan, form: 'AABA', sections: [...plan.sections, { id: 'B', name: 'B', chords: 'Ebmaj7 | Ab7 | Dm7 | G7' }], build: true, parts: [...plan.parts, { instrument: 'vibes', rhythm: 'swells', voicing: 'rh', volume: 0.3, seed: 1 }] });
    const c = compile(s);
    expect(c.sections.slice(0, 4).map((x) => x.name)).toEqual(['1: A1', '1: A2', '1: B', '1: A3']);
    expect(c.chords.find((x) => x.tick === c.sections[2].tick)!.sym).toBe('Ebmaj7');
    expect(c.byTrack[3][0].tick).toBe(c.sections[1].tick);
  });
  it('takes any order of sections, each in its own key', () => {
    const p: BackingPlan = { ...plan, form: 'ABABCB', times: 2, sections: [...plan.sections, { id: 'B', name: 'Chorus', chords: 'Ebmaj7 | F7' }, { id: 'C', name: 'Bridge', chords: 'Dbmaj7 | Ab7 | Dbmaj7 | F7', up: 3 }, { id: 'D', name: 'Spare', chords: 'nonsense' }] };
    expect(works(p)).toBe(true); // the spare section isn't played
    const c = compile(makeBacking(p));
    expect(c.sections.slice(0, 6).map((x) => x.name)).toEqual(['1: A1', '1: Chorus 1', '1: A2', '1: Chorus 2', '1: Bridge', '1: Chorus 3']);
    expect(c.sections.slice(0, 7).map((x) => c.bars[x.bar].key)).toEqual(['Bb', 'Bb', 'Bb', 'Bb', 'Db', 'Bb', 'Bb']);
    const up = inKey(p, 'C');
    expect(up.sections[2].chords).toBe('Ebmaj7 | Bb7 | Ebmaj7 | G7');
    expect(keyOf(up, up.sections[2]).key).toBe('Eb');
    const round = compile(makeBacking({ ...p, plan: 'fourth' }));
    expect(round.bars[round.sections[6 + 4].bar].key).toBe('F#');
  });
  it('writes the sections an order needs, and only redraws the one you ask for', () => {
    const p = arrange(rollPlan({ genre: 'jfusion', feel: 'sunny' }, luck(3)), 'AABACA', luck(4));
    expect(p.sections.map((x) => x.id)).toEqual(expect.arrayContaining(['A', 'B', 'C']));
    expect(works(p)).toBe(true);
    const q = redraw(p, 'C', luck(5));
    expect(q.sections.filter((x) => x.id !== 'C')).toEqual(p.sections.filter((x) => x.id !== 'C'));
    expect(q.sections.find((x) => x.id === 'C')!.chords).not.toBe(p.sections.find((x) => x.id === 'C')!.chords);
    expect(newSection(p, undefined, luck(6)).id).toBe('D');
  });
  it('still reads plans from before sections', () => {
    const { sections, ...old } = plan;
    const p = upgradePlan({ ...old, form: 'AAB', chords: 'C | F', chordsB: 'Am | G' })!;
    expect(p.sections.map((x) => x.chords)).toEqual(['C | F', 'Am | G']);
    expect(works(p)).toBe(true);
  });
  it('moves typed chords to another key', () => {
    expect(moveText('Dm7 G7 | Cmaj7 | %', 5, { key: 'F', scale: 'major' })).toBe('Gm7 C7 | Fmaj7 | %');
    expect(readChords('Dm7 Hello | C', meter()).bad).toEqual(['Hello']);
  });
});

const makeBackingRoots = (key: string, id: string) => progressionText(PROGRESSIONS.find((x) => x.id === id)!, key).split(/[\s|]+/);

describe('harmony', () => {
  it('every progression reads in every key', () => {
    for (const pr of PROGRESSIONS) for (const key of ['C', 'F#', 'Bb', 'Ab']) expect(readChords(progressionText(pr, key), meter()).bad, pr.id).toEqual([]);
  });
  it('writes chords that read, move and vary', () => {
    for (const scale of Object.keys(SCALES)) for (const color of ['triad', 'add', 'seventh', 'ninth', 'jazz', 'dom'] as Color[]) {
      const made = Array.from({ length: 30 }, (_, i) => makeChords({ key: 'Eb', scale, color }, luck(i * 31337 + 1)));
      for (const t of made) {
        const r = readChords(t, meter());
        expect(r.bad, t).toEqual([]);
        expect([4, 8]).toContain(r.bars);
        expect(new Set(r.chords.map((c) => c.sym)).size, t).toBeGreaterThan(1);
      }
      expect(new Set(made).size, `${scale} ${color}`).toBeGreaterThan(9);
    }
  });
  it('spells chords the way the key does', () => {
    expect(makeBackingRoots('A', 'circle')).toContain('G#m7b5');
    expect(progressionText(PROGRESSIONS.find((x) => x.id === 'minorpop')!, 'C#')).toBe('C#m | A | E | B');
  });
  it('knows how rich chords are', () => {
    expect(colorOf('C | G | Am | F')).toBe('triad');
    expect(colorOf('A7 | D7 | E9')).toBe('dom');
    expect(colorOf('Dm9 | G13 | Cmaj9')).toBe('ninth');
    expect(colorOf('Cmaj7 | Fmaj7 | Am7')).toBe('seventh');
  });
});

describe('grooves', () => {
  const meters = [meter(4, 4), meter(3, 4), meter(7, 8), meter(12, 8), meter(5, 4), meter(22, 8), meter(11, 16)];
  const dm = { chord: chordOf('Dm7') };
  it('fit inside the bar in any meter, whatever the seed', () => {
    for (const m of meters) for (const seed of [0, 3, 4711]) {
      const len = barLen(m);
      for (const st of Object.keys(DRUM_STYLES)) for (const busy of [0, 2]) {
        const hits = drumLine(m, st, 8, 0, { fills: 4, busy, seed }, (i) => i === 7);
        expect(hits.length, st).toBeGreaterThan(8);
        expect(hits.every((h) => h.at >= 0 && h.at < len * 8 && h.vel > 0 && h.vel < 128)).toBe(true);
        expect(new Set(hits.map((h) => `${h.at}${h.voice}`)).size).toBe(hits.length);
      }
      for (const st of Object.keys(BASS_STYLES)) for (const n of bassLine(m, 4, [{ at: 0, end: len * 4, ...dm }], st, 0, seed)) expect(n.at >= 0 && n.at < len * 4 && n.at + n.dur <= len * 4 + 1 && n.dur > 0, st).toBe(true);
      for (const st of Object.keys(COMP_RHYTHMS)) for (let b = 0; b < 4; b++) for (const h of compLine(m, st, b, seed)) expect(h.at >= 0 && h.at < len && h.vel > 0 && h.vel < 128, st).toBe(true);
    }
  });
  it('are the same every time, but not every bar', () => {
    const play = () => drumLine(meter(), 'funk', 16, 0, { fills: 0, busy: 2 }, () => false);
    expect(play()).toEqual(play());
    const bars = Array.from({ length: 16 }, (_, b) => play().filter((h) => h.at >= b * 1920 && h.at < (b + 1) * 1920).map((h) => `${h.at % 1920}${h.voice}`).join());
    expect(new Set(bars).size).toBeGreaterThan(4);
  });
  it('fill at the end of a section, and not when fills are off', () => {
    const toms = (fills: number) => drumLine(meter(), 'rock', 8, 0, { fills, busy: 0 }, (i) => i === 7).filter((h) => h.voice.startsWith('tom') || (h.voice === 'snare' && h.at % 480)).length;
    expect(toms(0)).toBe(0);
    expect(toms(4)).toBeGreaterThan(0);
  });
});

it('power chords and small voicings suit the instrument', () => {
  for (const chords of ['E5'.slice(0, 1) + 'm | G | A | B7', 'C#m7b5 | F#7 | Bm9 | D13']) for (const voicing of ['power', 'shell'] as const) {
    const c = compile(makeBacking({ ...plan, sections: [{ id: 'A', name: 'A', chords }], parts: [{ ...plan.parts[0], instrument: 'driveGuitar', rhythm: 'sustain', voicing }] }));
    const hits = new Map<number, typeof c.notes>();
    for (const n of c.byTrack[2]) hits.set(Math.floor(n.tick / 1920), [...(hits.get(Math.floor(n.tick / 1920)) ?? []), n]);
    for (const h of hits.values()) {
      expect(h).toHaveLength(3);
      for (const n of h) {
        if (voicing === 'power') { expect(n.gtr!.f).toBeGreaterThanOrEqual(0); expect([40, 45, 50, 55, 59, 64][n.gtr!.s] + n.gtr!.f).toBe(n.pitch); }
        else expect(n.pitch).toBeGreaterThan(52);
      }
    }
  }
});

it('every listed recording is in the app', () => {
  for (const [set, rows] of Object.entries(table)) for (const r of rows) expect(existsSync(`public/sounds/${set}/${r[0]}-${r[1]}-${r[2]}.mp3`), `${set} ${r}`).toBe(true);
});
