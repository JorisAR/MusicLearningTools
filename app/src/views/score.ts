// One page of sheet music for a track, in the shape the shared VexFlow renderer expects.
import { layoutLine, keySignature } from '@engine/notation/score.js';
import { isBass } from '../audio';
import type { Compiled, PlayNote } from '../compile';

export function buildScoreParts(c: Compiled, track: number, first: number, count: number) {
  const bars = c.bars.slice(first, first + count).map((b) => ({ tick: b.tick, length: b.len, meter: b.meter }));
  const from = bars[0].tick;
  const to = bars[bars.length - 1].tick + bars[bars.length - 1].length;
  // Guitar and bass are written an octave above how they sound, on one staff.
  const inst = c.song.tracks[track].instrument;
  const fretted = isBass(inst) || /guitar|nylon|steel/i.test(inst);
  const up = fretted ? 12 : 0;
  const all = c.byTrack[track];
  const notes = all.filter((n) => n.tick < to && n.tick + n.dur > from);
  // Two staves when the track really uses both halves of the keyboard.
  const low = all.filter((n) => n.pitch < 60).length / Math.max(1, all.length);
  const grand = !fretted && low > 0.12 && low < 0.88;
  const events = (list: PlayNote[]) => list.map((n) => ({ tick: n.tick, dur: n.dur, pitches: [n.pitch + up] }));
  const ks = keySignature(c.bars[first].key, c.bars[first].scale);
  const staves = grand
    ? [
        { clef: 'treble', bars: layoutLine(events(notes.filter((n) => n.pitch >= 60)), bars), chords: true },
        { clef: 'bass', bars: layoutLine(events(notes.filter((n) => n.pitch < 60)), bars) },
      ]
    : [{ clef: isBass(inst) || (!fretted && low >= 0.88) ? 'bass' : 'treble', bars: layoutLine(events(notes), bars), chords: true }];
  const symbols = bars.map((b) => c.chords.filter((x) => x.tick >= b.tick && x.tick < b.tick + b.length).map((x) => ({ start: Math.round((x.tick - b.tick) / 120) * 120, sym: x.sym })));
  return { key: ks.spec, flats: ks.flats, bars, staves, symbols };
}
