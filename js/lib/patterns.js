// Fretboard scale systems beyond CAGED.
//   perStringPatterns: N notes per string — 3NPS patterns (N=3) and pentatonic boxes (N=2).
// A pattern starts on scale degree k on the low E string and takes the next N scale notes on
// every string, so the B-string shift falls out of the pitches automatically.

import { TUNINGS } from './guitar.js';
import { mod12 } from './theory.js';

/**
 * @param rootPc      key root pitch class
 * @param intervals   scale intervals (the skeleton the pattern is built from)
 * @param perString   notes per string (3 = 3NPS, 2 = pentatonic boxes)
 * @param frets       highest fret shown
 * @param opts.extra  extra intervals to add where they fall inside each string's span (e.g. passing tones)
 * @returns [{ num, startDegree, cells: [{ s, f, midi }], min, max }]
 */
export function perStringPatterns(rootPc, intervals, perString, frets, { extra = [], tuning = TUNINGS.standard } = {}) {
  const ivs = [...new Set(intervals.map(mod12))].sort((a, b) => a - b);
  const pcs = new Set(ivs.map((iv) => mod12(rootPc + iv)));
  const extraPcs = new Set(extra.map((iv) => mod12(rootPc + iv)).filter((pc) => !pcs.has(pc)));
  const strings = tuning.midi.length;
  const out = [];

  ivs.forEach((iv, k) => {
    const first = mod12(rootPc + iv - tuning.midi[0]); // fret of degree k on the low string
    for (let base = first; base <= frets; base += 12) {
      // Ascending scale pitches from the starting note.
      const seq = [];
      for (let m = tuning.midi[0] + base; seq.length < strings * perString; m++) if (pcs.has(mod12(m))) seq.push(m);
      const cells = [];
      let i = 0;
      let ok = true;
      for (let s = 0; s < strings; s++)
        for (let j = 0; j < perString; j++) {
          const midi = seq[i++];
          const f = midi - tuning.midi[s];
          if (f < 0 || f > frets) ok = false;
          cells.push({ s, f, midi });
        }
      if (!ok) continue;
      // Passing tones inside each string's span.
      for (let s = 0; s < strings && extraPcs.size; s++) {
        const fs = cells.filter((c) => c.s === s).map((c) => c.f);
        for (let f = Math.min(...fs); f <= Math.max(...fs); f++) {
          const midi = tuning.midi[s] + f;
          if (extraPcs.has(mod12(midi))) cells.push({ s, f, midi, extra: true });
        }
      }
      const fs = cells.map((c) => c.f);
      out.push({ num: k + 1, startDegree: k, cells, min: Math.min(...fs), max: Math.max(...fs) });
    }
  });
  return out.sort((a, b) => a.min - b.min || a.num - b.num);
}

export const cellKey = (s, f) => `${s}:${f}`;
