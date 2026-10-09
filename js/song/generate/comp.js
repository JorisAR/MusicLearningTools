// Comping rhythms: when (and how long) a chord instrument plays within a bar.
// Patterns follow the meter's groups, so they work in 7/8 or 5/4 as well as 4/4.
// Output per bar: [{ at, dur, vel, arp? }] relative to the bar start. `arp` (if set) is the
// index of the chord tone to play instead of the whole chord.

import { barTicks, groupStarts, unitTicks } from '../model.js';

export const COMP_RHYTHMS = {
  sustain: 'Sustained',
  beats: 'Every beat',
  charleston: 'Charleston (1, &2)',
  anticipate: 'Push (1 + anticipation)',
  offbeat: 'Off-beats (skank)',
  funk: 'Funk stabs (16ths)',
  bossa: 'Bossa comp',
  arpUp: 'Arpeggio up',
  arpUpDown: 'Arpeggio up & down',
  off: 'Silent',
};

export const COMP_VOICINGS = {
  guitar: 'Guitar voicing',
  piano: 'Piano, both hands',
  rh: 'Piano, right hand',
};

export function compBar(meter, rhythm, barIndex) {
  const bt = barTicks(meter);
  const starts = groupStarts(meter);
  const u = unitTicks(meter.den);
  const e = Math.min(240, u); // an eighth (or the beat unit if shorter)
  const s = e / 2; // a sixteenth
  const groupEnd = (i) => starts[i + 1] ?? bt;
  const hits = [];
  const add = (at, dur, vel, arp = null) => at >= 0 && at < bt && hits.push({ at, dur: Math.max(30, Math.min(dur, bt - at)), vel, arp });

  switch (rhythm) {
    case 'off':
      break;
    case 'sustain':
      add(0, bt, 80);
      break;
    case 'beats':
      starts.forEach((g, i) => add(g, (groupEnd(i) - g) * 0.9, i === 0 ? 80 : 66));
      break;
    case 'charleston': {
      add(0, e * 1.5, 82);
      const second = (starts[1] ?? bt / 2) + e;
      add(second, e, 70);
      break;
    }
    case 'anticipate':
      add(0, bt - e - 20, 80);
      add(bt - e, e + 30, 72); // the push into the next bar
      break;
    case 'offbeat':
      starts.forEach((g, i) => groupEnd(i) - g > e && add(g + e, e * 0.8, 70));
      break;
    case 'funk': {
      const pattern = [0, 3, 6, 8, 10, 13, 14]; // 16th-note steps, repeating every bar of 4/4
      for (let step = 0; step * s < bt; step++) if (pattern.includes(step % 16)) add(step * s, s * 0.8, step % 4 === 0 ? 84 : 64);
      break;
    }
    case 'bossa': {
      const eighths = barIndex % 2 === 0 ? [0, 3, 6] : [2, 4, 6];
      for (const k of eighths) add(k * e, e * 1.6, k === 0 ? 76 : 64);
      break;
    }
    case 'arpUp':
    case 'arpUpDown': {
      let k = 0;
      for (let t = 0; t < bt; t += e) add(t, e * 1.1, t === 0 ? 80 : 64, rhythm === 'arpUp' ? k++ : upDown(k++));
      break;
    }
    default:
      add(0, bt, 80);
  }
  return hits;
}

// 0 1 2 3 2 1 0 1 2 3 … expressed as an index the caller wraps to the chord size.
function upDown(k) {
  const cycle = [0, 1, 2, 3, 2, 1];
  return cycle[k % cycle.length];
}

/** Notes of a chord for a given voicing kind, low to high (midi). */
export function voicingNotes(chord, kind) {
  if (kind === 'guitar' && chord.guitar) return chord.guitar.notes.map((n) => n.midi);
  if (kind === 'rh') return [...chord.piano.rh];
  return [...chord.piano.lh, ...chord.piano.rh];
}
