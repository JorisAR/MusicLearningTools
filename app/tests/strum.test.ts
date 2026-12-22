import { describe, it, expect } from 'vitest';
import { compile, strumOptions } from '../src/compile';
import { newSong, newTrack } from '../src/model';
import { COMPS } from '../src/playbook';

function play(instrument: string, rhythm: string, chords = [{ at: 0, sym: 'G' }, { at: 1920, sym: 'C' }], voicing: 'guitar' | 'shell' = 'guitar') {
  const s = newSong({ bars: 2 });
  s.patterns.p = { id: 'p', name: 'p', len: 3840, type: 'chords', chords, voicing, rhythm, seed: 0 };
  s.tracks = [newTrack({ instrument, clips: [{ id: 'c', at: 0, dur: 3840, pattern: 'p' }] })];
  return compile(s).byTrack[0];
}
/** Notes that belong to one strum, in the order they sound. */
const strums = (notes: ReturnType<typeof play>) => {
  const out: ReturnType<typeof play>[] = [];
  for (const n of notes) { const at = Math.floor((n.tick + 1) / 120); const l = out[out.length - 1]; if (l && Math.floor((l[0].tick + 1) / 120) === at) l.push(n); else out.push([n]); }
  return out;
};

describe('strumming', () => {
  it('uses the shapes a guitarist would', () => {
    const shape = (sym: string) => strumOptions(sym)[0].frets.map((f: number) => (f < 0 ? 'x' : f)).join('');
    expect(Object.fromEntries(['G', 'C', 'D', 'Em', 'Am', 'E', 'A', 'F', 'Bm'].map((x) => [x, shape(x)]))).toEqual({
      G: '320003', C: 'x32010', D: 'xx0232', Em: '022000', Am: 'x02210', E: '022100', A: 'x02220', F: '133211', Bm: 'x24432',
    });
  });
  it('goes down on the beat, and up with fewer strings in between', () => {
    const all = strums(play('steel', 'eighths'));
    const [down, up] = [all.filter((x) => x[0].tick % 480 < 60), all.filter((x) => x[0].tick % 480 >= 240)];
    expect(down.length).toBeGreaterThan(3);
    for (const x of down) expect(x.at(-1)!.pitch).toBeGreaterThan(x[0].pitch);
    for (const x of up) { expect(x[0].pitch).toBeGreaterThan(x.at(-1)!.pitch); expect(x.length).toBeLessThan(down[0].length); }
  });
  it('lets a string ring until it is played again or the chord changes', () => {
    const notes = play('steel', 'eighths');
    const low = notes.filter((n) => n.tick < 480 && n.gtr?.s === notes[0].gtr?.s);
    expect(low[0].dur).toBeGreaterThan(400); // the up stroke leaves it alone
    for (const n of notes) {
      if (n.tick < 1920) expect(n.tick + n.dur).toBeLessThanOrEqual(1920);
      for (const o of notes) if (o !== n && o.gtr?.s === n.gtr?.s && o.tick > n.tick) expect(n.tick + n.dur).toBeLessThanOrEqual(o.tick + 1);
    }
  });
  it('keeps fingerpicked notes ringing', () => {
    const notes = play('nylon', 'arpUp');
    expect(notes.filter((n) => n.dur > 300).length).toBeGreaterThan(notes.length / 2);
    for (const n of notes) if (n.tick < 1920) expect(n.tick + n.dur).toBeLessThanOrEqual(1920);
  });
  it('scratches on a guitar and leaves that out on a piano', () => {
    const short = (i: string) => play(i, 'scratch', undefined, 'shell').filter((n) => n.dur <= 22).length;
    expect(short('cleanGuitar')).toBeGreaterThan(3);
    expect(short('piano')).toBe(0);
  });
  it('plays one bass string between strums', () => { expect(strums(play('steel', 'boomchuck'))[0].length).toBe(1); });
  it('never breaks up a bar or a note', () => {
    for (const r of Object.keys(COMPS)) for (const i of ['steel', 'nylon', 'cleanGuitar', 'driveGuitar', 'banjo']) for (const n of play(i, r)) {
      expect(n.dur).toBeGreaterThan(0);
      expect(n.vel).toBeLessThanOrEqual(127);
      expect(n.tick + n.dur).toBeLessThanOrEqual(3841);
    }
  });
});
