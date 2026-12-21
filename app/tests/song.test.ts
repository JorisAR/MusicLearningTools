import { describe, expect, it } from 'vitest';
import { textToChords, chordsToText } from '../src/chordtext';
import { compile } from '../src/compile';
import { LIBRARY } from '../src/library';
import { meter } from '../src/model';
import { chordScale } from '@engine/lib/chordscale.js';
import { parseChord } from '@engine/lib/chords.js';

describe('typing chords', () => {
  const four = (i: number) => ({ at: i * 1920, len: 1920, meter: meter(4, 4) });
  it('splits a bar evenly and holds with dots', () => {
    const r = textToChords('Dm9 G13 | Cmaj9 | . . . A7', four);
    expect(r.chords.map((c: any) => [c.at, c.sym])).toEqual([[0, 'Dm9'], [960, 'G13'], [1920, 'Cmaj9'], [3840 + 1440, 'A7']]);
    expect(r.bars).toBe(3);
  });
  it('survives a round trip', () => {
    const text = 'Dm9 G13 | Cmaj9 | . . . A7';
    const r = textToChords(text, four);
    const again = textToChords(chordsToText(r.chords, [0, 1, 2].map(four)), four);
    expect(again.chords).toEqual(r.chords);
  });
});

it('names chords from the song’s own key', () => {
  expect(chordScale(parseChord('Em9'), 'E', 'minor').why).toBe('i chord of the key');
  expect(chordScale(parseChord('Em7'), 'G', 'major').why).toBe('vi chord of the key');
  expect(chordScale(parseChord('Dm7'), 'C', 'major').why).toBe('ii chord of the key');
});

it('every library song has sound from start to end', () => {
  for (const s of LIBRARY) {
    const c = compile(s);
    expect(c.notes.length, s.title).toBeGreaterThan(20);
    expect(c.lengthSec).toBeGreaterThan(20);
  }
});
