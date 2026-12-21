// Built-in songs: written or generated here, or in the public domain.
import { PPQ, newSong, newTrack, meter, type Song, type Note, type Pattern, type Track } from './model';

const B = PPQ * 4;
type Draft = Pattern extends infer P ? (P extends Pattern ? Omit<P, 'id'> : never) : never;
type Row = [track: Partial<Track> & { id: string }, clips: [at: number, dur: number, pattern: string][]];

function build(base: Partial<Song> & { id: string; title: string }, rows: Row[], patterns: Record<string, Draft>): Song {
  const s = newSong({ library: true, updated: 0, ...base });
  for (const [k, p] of Object.entries(patterns)) s.patterns[k] = { id: k, ...p } as Pattern;
  s.tracks = rows.map(([t, clips]) => newTrack({ ...t, clips: clips.map(([at, dur, pattern], i) => ({ id: `${t.id}-${i}`, at, dur, pattern })) }));
  return s;
}
const line = (step: number, seq: (number | null)[], vel = 88): Note[] => seq.flatMap((p, i) => (p == null ? [] : [{ at: i * step, dur: step * 0.9, pitch: p, vel: i % 4 ? vel - 12 : vel }]));

// Bach, Prelude in C major BWV 846 (1722): each bar is five notes, arpeggiated twice.
const BACH = `60 64 67 72 76|60 62 69 74 77|59 62 67 74 77|60 64 67 72 76|60 64 69 76 81|60 62 66 69 74|59 62 67 74 79|59 60 64 67 72
57 60 64 67 72|50 57 62 66 72|55 59 62 67 71|55 58 64 67 73|53 57 62 69 74|53 56 62 65 71|52 55 60 67 72|52 53 57 60 65
50 53 57 60 65|43 50 55 59 65|48 52 55 60 64|48 55 58 60 64|41 53 57 60 64|42 48 57 60 63|44 53 59 60 62|43 53 55 59 62
43 52 55 60 64|43 50 55 60 65|43 50 55 59 65|43 51 57 60 66|43 52 55 60 67|43 50 55 60 65|43 50 55 59 65|36 48 55 58 64`
  .split(/[|\n]/).map((b) => b.trim().split(' ').map(Number));

function prelude(): Song {
  const lh: Note[] = [];
  const rh: Note[] = [];
  const s = PPQ / 4;
  BACH.forEach((b, i) => {
    for (const half of [0, 8]) {
      const at = i * B + half * s;
      lh.push({ at, dur: 8 * s, pitch: b[0], vel: 74 }, { at: at + s, dur: 7 * s, pitch: b[1], vel: 66 });
      [b[2], b[3], b[4], b[2], b[3], b[4]].forEach((p, k) => rh.push({ at: at + (k + 2) * s, dur: s, pitch: p, vel: k % 3 === 2 ? 78 : 70 }));
    }
  });
  const run = (bar: number, low: number[], seq: number[]) => {
    low.forEach((p, i) => lh.push({ at: bar * B + i * s, dur: B - i * s, pitch: p, vel: 70 }));
    seq.forEach((p, k) => rh.push({ at: bar * B + (k + 2) * s, dur: s, pitch: p, vel: 70 }));
  };
  run(32, [36, 48], [53, 57, 60, 65, 60, 57, 60, 57, 53, 57, 53, 50, 53, 50]);
  run(33, [36, 47], [67, 71, 74, 77, 74, 71, 74, 71, 67, 71, 62, 65, 64, 62]);
  for (const p of [36, 48]) lh.push({ at: 34 * B, dur: B, pitch: p, vel: 70 });
  for (const p of [64, 67, 72]) rh.push({ at: 34 * B, dur: B, pitch: p, vel: 70 });
  const len = 35 * B;
  return build(
    {
      id: 'lib-prelude', title: 'Prelude in C', credit: 'J. S. Bach, BWV 846', bars: 35, tempos: [{ at: 0, bpm: 72 }],
      sections: [{ bar: 0, name: 'Opening' }, { bar: 11, name: 'Descent' }, { bar: 23, name: 'Pedal' }, { bar: 31, name: 'Coda' }], view: { lanes: ['fall'] },
    },
    [
      [{ id: 'rh', name: 'Right hand', color: 2 }, [[0, len, 'p-rh']]],
      [{ id: 'lh', name: 'Left hand', color: 1 }, [[0, len, 'p-lh']]],
    ],
    { 'p-rh': { name: 'Right hand', type: 'notes', len, notes: rh }, 'p-lh': { name: 'Left hand', type: 'notes', len, notes: lh } },
  );
}

function lateTram(): Song {
  const lead = [null, 69, 72, 76, 74, null, 72, 69, 71, null, 76, 74, 71, 69, 67, null, 64, 67, 71, 74, 72, null, 71, 67, 69, null, 73, 76, 77, 76, 73, 69];
  const follow = { type: 'follow', harmony: 'keys', rhythmFrom: null, len: B * 4, voicing: 'guitar', octave: 0 } as const;
  return build(
    {
      id: 'lib-tram', title: 'Late Tram', credit: 'Bass and guitar follow the keys', key: 'C', bars: 24, swing: 0.12, tempos: [{ at: 0, bpm: 92 }],
      sections: [{ bar: 0, name: 'Intro' }, { bar: 4, name: 'Verse' }, { bar: 12, name: 'Bridge' }, { bar: 20, name: 'Out' }], view: { lanes: ['tab', 'fall'], focus: 'gtr' },
    },
    [
      [{ id: 'lead', name: 'Lead', instrument: 'altoSax', color: 0, volume: 0.75 }, [[B * 4, B * 8, 'lead'], [B * 20, B * 4, 'lead']]],
      [{ id: 'keys', name: 'Keys', instrument: 'epiano', color: 2, volume: 0.7 }, [[0, B * 12, 'verse'], [B * 12, B * 8, 'bridge'], [B * 20, B * 4, 'verse']]],
      [{ id: 'gtr', name: 'Guitar', instrument: 'jazzGuitar', color: 1, volume: 0.6 }, [[B * 4, B * 8, 'chop'], [B * 12, B * 8, 'pick']]],
      [{ id: 'bass', name: 'Bass', instrument: 'fingerBass', color: 3, volume: 0.85 }, [[B * 2, B * 10, 'kickbass'], [B * 12, B * 8, 'walk'], [B * 20, B * 4, 'kickbass']]],
      [{ id: 'drums', name: 'Drums', kind: 'drums', instrument: 'drums', color: 4, volume: 0.6 }, [[B * 2, B * 10, 'groove'], [B * 12, B * 8, 'groove'], [B * 20, B * 4, 'groove']]],
    ],
    {
      lead: { name: 'Lead line', type: 'notes', len: B * 4, notes: line(PPQ / 2, lead) },
      verse: { name: 'Verse chords', type: 'chords', len: B * 4, voicing: 'piano', rhythm: 'charleston', chords: [{ at: 0, sym: 'Dm9' }, { at: B, sym: 'G13' }, { at: B * 2, sym: 'Cmaj9' }, { at: B * 3, sym: 'A7b13' }] },
      bridge: { name: 'Bridge chords', type: 'chords', len: B * 4, voicing: 'piano', rhythm: 'sustain', chords: [{ at: 0, sym: 'Fmaj9' }, { at: B, sym: 'Em7' }, { at: B * 2, sym: 'Ebmaj9' }, { at: B * 3, sym: 'Dm9' }, { at: B * 3.5, sym: 'G13' }] },
      chop: { name: 'Offbeat chops', ...follow, role: 'chords', style: 'offbeat' },
      pick: { name: 'Picked chords', ...follow, role: 'arp', style: 'arpUpDown' },
      kickbass: { name: 'Locked to kick', ...follow, role: 'bass', style: 'root5', rhythmFrom: 'drums' },
      walk: { name: 'Walking bass', ...follow, role: 'bass', style: 'walking' },
      groove: { name: 'Funk groove', type: 'beat', len: B * 4, style: 'funk', meter: null },
    },
  );
}

function unevenStairs(): Song {
  const bar = 7 * 240;
  return build(
    {
      id: 'lib-seven', title: 'Uneven Stairs', credit: 'A 5-beat riff over a 7/8 band', key: 'E', scale: 'minor', bars: 24, meters: [{ bar: 0, meter: meter(7, 8, [2, 2, 3]) }], tempos: [{ at: 0, bpm: 118 }],
      sections: [{ bar: 0, name: 'Riff' }, { bar: 8, name: 'Lift' }, { bar: 16, name: 'Return' }], view: { lanes: ['fall'] },
    },
    [
      [{ id: 'riff', name: 'Riff in 5', instrument: 'cleanGuitar', color: 1, volume: 0.65 }, [[0, bar * 24, 'riff']]],
      [{ id: 'pad', name: 'Pad', instrument: 'strings', color: 4, volume: 0.5 }, [[0, bar * 8, 'low'], [bar * 8, bar * 8, 'high'], [bar * 16, bar * 8, 'low']]],
      [{ id: 'bass', name: 'Bass', instrument: 'fingerBass', color: 3, volume: 0.85 }, [[bar * 4, bar * 20, 'bass']]],
      [{ id: 'drums', name: 'Drums', kind: 'drums', instrument: 'drums', color: 0, volume: 0.6 }, [[bar * 4, bar * 20, 'beat']]],
    ],
    {
      riff: { name: '5-beat riff', type: 'notes', len: 5 * 240, notes: line(240, [64, 71, 76, 74, 71]) },
      low: { name: 'Riff chords', type: 'chords', len: bar * 4, chords: [{ at: 0, sym: 'Em9' }, { at: bar * 2, sym: 'Cmaj7' }], voicing: 'rh', rhythm: 'sustain' },
      high: { name: 'Lift chords', type: 'chords', len: bar * 8, chords: [{ at: 0, sym: 'Am9' }, { at: bar * 2, sym: 'D13' }, { at: bar * 4, sym: 'Gmaj9' }, { at: bar * 6, sym: 'B7' }], voicing: 'rh', rhythm: 'sustain' },
      bass: { name: 'Octaves on the kick', type: 'follow', len: bar * 4, harmony: 'pad', rhythmFrom: 'drums', role: 'bass', style: 'octaves', voicing: 'piano', octave: 0 },
      beat: { name: 'Seven', type: 'beat', len: bar * 4, style: 'rock', meter: null },
    },
  );
}

export const LIBRARY: Song[] = [lateTram(), prelude(), unevenStairs()];
