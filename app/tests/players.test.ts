import { describe, it, expect } from 'vitest';
import { compile, chordOf } from '../src/compile';
import { makeBacking, rollPlan, type BackingPlan } from '../src/bands';
import { GENRES } from '../src/genres';
import { drumLine, lockToKick } from '../src/groove';
import { POCKETS, banjoGrip, inRange, onStrings, playable, rangeOf } from '../src/players';
import { meter, newSong, newTrack, normalizeSong, type Voicing } from '../src/model';
import { isGuitar } from '../src/fx';
import { INSTRUMENTS } from '../src/audio';

const luck = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffff) / 65536; };
const plan: BackingPlan = {
  genre: 'rock', feel: 'classic', key: 'C', scale: 'major', bpm: 120, swing: 0, meter: [4, 4], drums: { kit: 'drums', style: 'rock', seed: 0, busy: 1, fills: 4 }, bass: { instrument: 'fingerBass', style: 'riff16', seed: 3 },
  parts: [{ instrument: 'cleanGuitar', rhythm: 'eighths', voicing: 'guitar', volume: 0.5, seed: 0 }, { instrument: 'organ', rhythm: 'stabs', voicing: 'rh', volume: 0.4, seed: 1 }],
  sections: [{ id: 'A', name: 'Verse', chords: 'C | F | G | C' }, { id: 'B', name: 'Chorus', chords: 'Am | F | C | G' }], form: 'ABAB', times: 1, plan: 'stay', build: false, shape: true, ends: true, pocket: 'laid',
};
type Notes = ReturnType<typeof compile>['byTrack'][number];
/** Everything wrong with a part, for its instrument. */
function wrong(notes: Notes, instrument: string): string[] {
  const r = rangeOf(instrument);
  const out = notes.filter((n) => n.pitch < r.lo || n.pitch > r.hi).map((n) => `${n.pitch} is out of range`);
  const chords = new Map<number, Notes>();
  for (const n of notes) { const k = Math.floor(n.tick / 40); chords.set(k, [...(chords.get(k) ?? []), n]); }
  for (const c of chords.values()) {
    const p = [...c.map((n) => n.pitch)].sort((a, b) => a - b);
    if (p.length > r.voices) out.push(`${p.length} notes at once`);
    if (isGuitar(instrument) && instrument !== 'banjo') {
      const down = c.flatMap((n) => (n.gtr?.f ? [n.gtr.f] : [])); // open strings need no finger
      if (down.length && Math.max(...down) - Math.min(...down) > 4) out.push(`no hand can hold ${p}`);
      if (c.some((n) => !n.gtr)) out.push(`no string for ${p}`);
      else if (new Set(c.map((n) => n.gtr!.s)).size < c.length) out.push(`two notes on a string: ${p}`);
      if (c.some((n) => n.gtr && [40, 45, 50, 55, 59, 64][n.gtr.s] + n.gtr.f !== n.pitch)) out.push('the string and the note differ');
    }
  }
  if (r.voices === 1) notes.forEach((n, i) => { if (notes[i + 1] && n.tick + n.dur > notes[i + 1].tick) out.push('two notes overlap'); });
  return out;
}

describe('parts a person could play', () => {
  it('in every feel', () => {
    let n = 3;
    const bad = new Set<string>();
    for (const g of GENRES) for (const f of g.feels) for (let i = 0; i < 6; i++) {
      const s = makeBacking(rollPlan({ genre: g.id, feel: f.id }, luck(++n * 7919)));
      compile(s).byTrack.forEach((t, k) => { if (s.tracks[k].kind !== 'drums') for (const w of wrong(t, s.tracks[k].instrument)) bad.add(`${f.id} ${s.tracks[k].instrument}: ${w}`); });
    }
    expect([...bad].slice(0, 12).join('\n')).toBe('');
  });
  it('with any instrument on any voicing and rhythm', () => {
    const bad = new Set<string>();
    for (const instrument of INSTRUMENTS.flatMap((g) => g.ids)) for (const voicing of ['piano', 'rh', 'guitar', 'power', 'shell'] as Voicing[]) for (const rhythm of ['strum', 'arpUp', 'sustain', 'scratch']) for (const octave of [-1, 0, 1]) {
      const s = newSong({ bars: 4 });
      s.patterns.c = { id: 'c', type: 'chords', name: '', len: 7680, voicing: 'rh', rhythm: 'sustain', chords: ['Cmaj9', 'F#m7b5', 'Bb13', 'G/B'].map((sym, i) => ({ at: i * 1920, sym })) };
      s.patterns.f = { id: 'f', type: 'follow', name: '', len: 1920, harmony: 'h', rhythmFrom: null, role: rhythm === 'arpUp' ? 'arp' : 'chords', style: rhythm, voicing, octave };
      s.tracks = [newTrack({ id: 'h', clips: [{ id: '1', at: 0, dur: 7680, pattern: 'c' }] }), newTrack({ instrument, clips: [{ id: '2', at: 0, dur: 7680, pattern: 'f' }] })];
      const t = compile(s).byTrack[1];
      expect(t.length, `${instrument} ${voicing} ${rhythm}`).toBeGreaterThan(0);
      for (const w of wrong(t, instrument)) bad.add(`${instrument} ${voicing} ${rhythm} ${octave}: ${w}`);
    }
    expect([...bad].slice(0, 12)).toEqual([]);
  });
  it('leaves what you wrote yourself alone', () => {
    const s = newSong({ bars: 1, pocket: 'drag' });
    s.patterns.n = { id: 'n', type: 'notes', name: '', len: 1920, notes: [{ at: 0, dur: 960, pitch: 30, vel: 90 }, { at: 0, dur: 960, pitch: 33, vel: 90 }] };
    s.tracks = [newTrack({ instrument: 'altoSax', clips: [{ id: '1', at: 0, dur: 1920, pattern: 'n' }] })];
    expect(compile(s).byTrack[0].map((x) => [x.pitch, x.dur, x.sec])).toEqual([[30, 960, 0], [33, 960, 0]]);
  });
  it('knows the strings', () => {
    expect(onStrings([48, 52, 55, 60, 64])?.map((x) => x.f)).toEqual([3, 2, 0, 1, 0]);
    expect(onStrings([48, 49, 50, 51])).toBe(null);
    expect(inRange(30, rangeOf('flute'))).toBe(66);
    expect(playable([40, 52, 59, 64, 67, 71], 'vibes')).toHaveLength(4);
    for (const sym of ['G', 'C', 'D7', 'Em', 'F#m7b5', 'Bbmaj9']) expect(banjoGrip(chordOf(sym), []), sym).toHaveLength(4);
  });
  it('gives a drummer two hands', () => {
    const sticks = new Set(['snare', 'ghost', 'rim', 'hat', 'hatOpen', 'ride', 'bell', 'crash', 'tomHigh', 'tomLow']);
    for (const style of ['funk', 'metal', 'disco', 'salsa', 'secondline']) for (const seed of [0, 5, 9, 14]) for (const level of [0, 1, 2] as const) {
      const at = new Map<number, number>();
      for (const h of drumLine(meter(4, 4), style, 8, 0, { fills: 4, busy: 2, seed, level }, () => false)) if (sticks.has(h.voice)) at.set(h.at, (at.get(h.at) ?? 0) + 1);
      expect(Math.max(...at.values()), `${style} ${seed}`).toBeLessThanOrEqual(2);
    }
  });
});

describe('a band playing a song', () => {
  const c = compile(makeBacking(plan));
  const during = (t: number, name: string) => { const s = c.sections.find((x) => x.name.startsWith(name))!; return c.byTrack[t].filter((n) => n.tick >= s.tick && n.tick < s.end); };
  const loud = (l: { vel: number }[]) => l.reduce((n, x) => n + x.vel, 0) / l.length;
  it('has an intro and an ending on the home chord', () => {
    expect(c.sections.map((s) => s.name)).toEqual(['Intro', 'Verse 1', 'Chorus 1', 'Verse 2', 'Chorus 2', 'Ending']);
    expect(c.chords.at(-1)!.sym).toBe('C');
    expect(during(1, 'Intro').every((n) => n.tick >= 1920 * 2)).toBe(true);
    expect(during(0, 'Ending').length).toBe(2);
  });
  it('holds back in the verse and opens up in the chorus', () => {
    for (const t of [0, 1, 2]) expect(loud(during(t, 'Chorus')), `track ${t}`).toBeGreaterThan(loud(during(t, 'Verse')) * 1.1);
    expect(during(2, 'Chorus').length).toBeGreaterThan(during(2, 'Verse').length);
    expect(during(3, 'Verse').length).toBe(0);
    expect(during(3, 'Chorus').length).toBeGreaterThan(0);
  });
  it('plays the same chords in one pattern, so there is one place to change them', () => {
    const s = makeBacking(plan);
    expect(new Set(s.tracks[2].clips.map((x) => x.pattern)).size).toBe(3); // verse, chorus, last chord
  });
  it('survives saving', () => {
    const s = makeBacking(plan);
    expect(compile(normalizeSong(JSON.parse(JSON.stringify(s)))).notes.map((n) => [n.sec, n.pitch, n.vel])).toEqual(c.notes.map((n) => [n.sec, n.pitch, n.vel]));
  });
  it('without the new settings plays as it always did: on the grid, every section alike', () => {
    const s = makeBacking({ ...plan, shape: false, ends: false, pocket: 'grid' });
    expect(s.tracks.every((t) => t.clips.every((x) => x.level == null))).toBe(true);
    for (const n of compile(s).notes) expect(n.sec).toBeCloseTo((n.tick / 480) * 0.5, 6);
  });
  it('sits behind the beat, never before it, and never by much', () => {
    for (const pocket of Object.keys(POCKETS)) for (const n of compile(makeBacking({ ...plan, pocket })).notes) {
      const by = n.sec - (n.tick / 480) * 0.5;
      expect(by).toBeGreaterThanOrEqual(-1e-9);
      expect(by).toBeLessThan(0.045);
    }
    const snares = c.byTrack[0].filter((n) => n.pitch === 38).map((n) => n.sec - (n.tick / 480) * 0.5);
    const kicks = c.byTrack[0].filter((n) => n.pitch === 36).map((n) => n.sec - (n.tick / 480) * 0.5);
    const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
    expect(mean(snares)).toBeGreaterThan(mean(kicks) + 0.008);
  });
  it('puts the bass with the kick', () => {
    const share = (lock: boolean) => {
      const s = makeBacking(plan);
      if (!lock) for (const p of Object.values(s.patterns)) if (p.type === 'follow') delete p.lock;
      const x = compile(s);
      const bass = new Set(x.byTrack[1].map((n) => n.tick));
      const kicks = x.byTrack[0].filter((n) => n.pitch === 36 && n.tick >= 1920 * 4);
      return kicks.filter((n) => bass.has(n.tick)).length / kicks.length;
    };
    expect(share(true)).toBeGreaterThan(share(false));
    expect(share(true)).toBeGreaterThan(0.75);
    const line = [{ at: 0, dur: 400, pitch: 36, vel: 90 }, { at: 1080, dur: 200, pitch: 40, vel: 90 }];
    expect(lockToKick(line, [0, 1200], 'riff8').map((n) => n.at)).toEqual([0, 1200]);
    expect(lockToKick(line, [0, 1200], 'walking')).toBe(line);
  });
  it('gives the second player the gaps', () => {
    const s = makeBacking({ ...plan, shape: false, ends: false, parts: [{ ...plan.parts[0], instrument: 'clav', voicing: 'shell', rhythm: 'clav' }, { ...plan.parts[1], instrument: 'wurli', rhythm: 'montuno', voicing: 'rh', seed: 2 }] });
    const [lead, extra] = compile(s).byTrack.slice(2);
    const at = new Set(lead.map((n) => n.tick));
    expect(extra.length).toBeGreaterThan(0);
    const hits = new Set(extra.map((n) => n.tick));
    expect([...hits].filter((t) => at.has(t)).length / hits.size).toBeLessThan(0.6);
  });
});

describe('a flute over the chords', () => {
  const plays = (level?: 0 | 2, instrument = 'flute', phrases = true) => {
    const s = newSong({ bars: 32, tempos: [{ at: 0, bpm: 90 }] });
    s.patterns.c = { id: 'c', type: 'chords', name: '', len: 1920 * 4, voicing: 'rh', rhythm: 'sustain', chords: ['Dm7', 'G7', 'Cmaj7', 'Am7'].map((sym, i) => ({ at: i * 1920, sym })) };
    s.patterns.f = { id: 'f', type: 'follow', name: '', len: 1920, harmony: 'h', rhythmFrom: null, role: 'chords', style: 'swells', voicing: 'shell', octave: 0, seed: 7, ...(phrases && { phrases }) };
    s.tracks = [newTrack({ id: 'h', clips: [{ id: '1', at: 0, dur: 1920 * 32, pattern: 'c' }] }), newTrack({ instrument, clips: [{ id: '2', at: 0, dur: 1920 * 32, pattern: 'f', ...(level != null && { level }) }] })];
    return compile(normalizeSong(JSON.parse(JSON.stringify(s)))).byTrack[1];
  };
  it('joins its long notes with short runs', () => {
    for (const instrument of ['flute', 'altoSax', 'violin', 'cello', 'trumpet']) {
      const l = plays(undefined, instrument);
      expect(wrong(l, instrument)).toEqual([]);
      const run = l.filter((n) => n.dur <= 240);
      expect(run.length, instrument).toBeGreaterThan(15);
      expect(run.every((n) => n.slur)).toBe(true);
      const white = new Set([0, 2, 4, 5, 7, 9, 11]);
      expect(l.every((n) => white.has(n.pitch % 12)), instrument).toBe(true);
      l.forEach((n, i) => {
        if (n.dur <= 240 && l[i + 1]) expect(Math.abs(l[i + 1].pitch - n.pitch), `${instrument} at ${n.tick}`).toBeLessThanOrEqual(5);
        if (n.slur) { expect(l[i - 1].tick + l[i - 1].dur).toBe(n.tick); expect(l[i - 1].pitch).not.toBe(n.pitch); }
      });
      expect(l.some((n, i) => l[i + 1] && l[i + 1].tick - n.tick - n.dur >= 100), `${instrument} breathes`).toBe(true);
    }
  });
  it('plays less when it holds back', () => expect(plays(0).length).toBeLessThan(plays(2).length));
  it('is the same every time, and old songs keep their long notes', () => {
    expect(plays()).toEqual(plays());
    expect(plays(undefined, 'flute', false).every((n) => !n.slur && n.dur >= 480)).toBe(true);
  });
});

describe('palm mutes', () => {
  const chug = (instrument: string, rhythm: string) => {
    const s = newSong({ bars: 2 });
    s.patterns.c = { id: 'c', type: 'chords', name: '', len: 3840, voicing: 'power', rhythm, seed: 0, chords: [{ at: 0, sym: 'E' }] };
    s.tracks = [newTrack({ instrument, clips: [{ id: '1', at: 0, dur: 3840, pattern: 'c' }] })];
    return compile(s).byTrack[0];
  };
  it('are for the light notes of a chug on a distorted guitar', () => {
    for (const rhythm of ['chug', 'gallop']) {
      const l = chug('driveGuitar', rhythm);
      expect(l.some((n) => n.palm)).toBe(true);
      expect(l.some((n) => !n.palm)).toBe(true);
      const loud = (p: boolean) => l.filter((n) => !!n.palm === p).reduce((a, n, _, x) => a + n.vel / x.length, 0);
      expect(loud(false)).toBeGreaterThan(loud(true));
    }
    expect(chug('driveGuitar', 'power').some((n) => n.palm)).toBe(false);
    expect(chug('steel', 'chug').some((n) => n.palm)).toBe(false);
  });
});

describe('power chords by name', () => {
  const play = (instrument: string, voicing: Voicing, rhythm: string, chords = ['E5', 'A5', 'C5/G', 'Bb5']) => {
    const s = newSong({ bars: 4, key: 'E', scale: 'minor' });
    s.patterns.c = { id: 'c', type: 'chords', name: '', len: 7680, voicing, rhythm, chords: chords.map((sym, i) => ({ at: i * 1920, sym })) };
    s.tracks = [newTrack({ instrument, clips: [{ id: '1', at: 0, dur: 7680, pattern: 'c' }] })];
    return compile(s);
  };
  it('sound on every instrument, without a third', () => {
    for (const instrument of INSTRUMENTS.flatMap((g) => g.ids)) for (const voicing of ['piano', 'rh', 'guitar', 'power', 'shell'] as Voicing[]) for (const rhythm of ['strum', 'arpUp', 'chug']) {
      const c = play(instrument, voicing, rhythm);
      const name = `${instrument} ${voicing} ${rhythm}`;
      expect(wrong(c.byTrack[0], instrument), name).toEqual([]);
      for (const [bar, pcs] of [[4, 11], [9, 4], [0, 7], [10, 5]].entries()) {
        const l = c.byTrack[0].filter((n) => n.tick >= bar * 1920 && n.tick < (bar + 1) * 1920);
        expect(l.length, `${name} bar ${bar}`).toBeGreaterThan(0);
        expect(l.every((n) => pcs.includes(n.pitch % 12)), `${name} bar ${bar}: ${l.map((n) => n.pitch)}`).toBe(true);
      }
    }
  });
  it('are played as power chords by a guitar on any voicing', () => {
    for (const voicing of ['guitar', 'shell', 'rh'] as Voicing[]) expect(play('driveGuitar', voicing, 'sustain').byTrack[0].slice(0, 3).map((n) => n.pitch).sort()).toEqual([40, 47, 52]);
  });
  it('take their scale from the key', () => {
    expect(play('piano', 'rh', 'sustain').chords.map((c) => `${c.sym} ${c.scale.scale}`)).toEqual(['E5 minor', 'A5 dorian', 'C5/G lydian', 'Bb5 major']);
  });
});
