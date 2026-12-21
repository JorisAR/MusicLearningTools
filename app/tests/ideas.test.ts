import { describe, it, expect, vi } from 'vitest';
vi.hoisted(() => { Object.assign(globalThis, { requestAnimationFrame: () => 0, window: Object.assign(new EventTarget(), { setTimeout: () => 0 }) }); });
vi.mock('../src/storage', () => ({ saveSong: async () => {}, loadSong: async () => null, listSongs: async () => [], deleteSong: async () => {} }));
import { song, compiled, openSong, undo, currentClip } from '../src/state';
import { addPattern, addPlayer, addTrack, rechord, revary, rewrite } from '../src/ops';
import { makeBacking, rollPlan } from '../src/bands';
import { meter, newSong, type NotesPattern } from '../src/model';

const notes = () => currentClip.value!.pattern as NotesPattern;
describe('making things up inside a song', () => {
  it('writes melodies and riffs that fit the pattern, in any meter', () => {
    for (const [n, d] of [[4, 4], [7, 8], [22, 8], [5, 16]]) for (const instrument of ['altoSax', 'bass', 'crunchGuitar', 'drums']) for (let i = 0; i < 8; i++) {
      openSong(newSong({ bars: 8, key: 'E', scale: 'dorian', meters: [{ bar: 0, meter: meter(n, d) }] }));
      addTrack(instrument);
      const idea = instrument === 'drums' ? 'beat' : i % 2 ? 'riff' : 'melody';
      addPattern(song.value.tracks[0].id, 0, 'notes', idea);
      const list = notes().notes;
      expect(list.length, `${n}/${d} ${instrument} ${idea}`).toBeGreaterThan(1);
      expect(list.filter((x) => !(x.at >= 0 && x.at < notes().len && x.dur > 0 && x.vel > 0 && x.vel < 128)), `${n}/${d} ${instrument} ${idea} ${notes().len}`).toEqual([]);
      if (instrument !== 'drums') expect(list.every((x) => [1, 2, 4, 6, 7, 9, 11].includes(x.pitch % 12)), JSON.stringify(list.map((x) => x.pitch))).toBe(true);
      if (instrument === 'bass') expect(Math.max(...list.map((x) => x.pitch))).toBeLessThanOrEqual(50);
      const before = JSON.stringify(list);
      rewrite(currentClip.value!.clip.id, idea);
      expect(JSON.stringify(notes().notes)).not.toBe(before);
      undo();
      expect(JSON.stringify(notes().notes)).toBe(before);
    }
  });
  it('randomizes a whole song in one undo step each', () => {
    for (let i = 0; i < 12; i++) {
      openSong(makeBacking(rollPlan()));
      const len = compiled.value.length;
      const before = JSON.stringify(song.value.patterns);
      const tracks = song.value.tracks.length;
      for (const fn of [revary, rechord, addPlayer]) {
        fn();
        expect(compiled.value.broken.size).toBe(0);
        expect(compiled.value.length).toBe(len);
        expect(compiled.value.byTrack.every((t) => t.length > 0)).toBe(true);
      }
      expect(song.value.tracks.length).toBe(tracks + 1);
      undo(); undo(); undo();
      expect(JSON.stringify(song.value.patterns)).toBe(before);
    }
  });
  it('builds a band from nothing', () => {
    openSong(newSong({ bars: 8 }));
    addPlayer();
    expect(song.value.tracks[0].kind).toBe('drums');
    addTrack('piano');
    addPattern(song.value.tracks[1].id, 0, 'chords', 'made');
    addPlayer();
    expect(song.value.tracks[2].instrument.toLowerCase()).toContain('bass');
    addPlayer();
    expect(compiled.value.byTrack.every((t) => t.length > 0)).toBe(true);
  });
});
