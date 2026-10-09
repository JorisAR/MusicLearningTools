// Song timeline → engraving-ready score data (no rendering here).
// Notes are quantized to 16ths, split at bar lines and at chord changes (tied), and broken
// into standard durations so a renderer can draw them directly.

import { pitchClass, mod12, KEYS, SCALES, FLAT_NAMES, SHARP_NAMES } from '../lib/theory.js';
import { transposeSymbol } from '../lib/chords.js';
import { SAXES } from '../lib/sax.js';

export const GRID = 120; // 16th note
// [ticks, vexflow duration, dots]
const DURS = [
  [1920, 'w', 0],
  [1440, 'h', 1],
  [960, 'h', 0],
  [720, 'q', 1],
  [480, 'q', 0],
  [360, '8', 1],
  [240, '8', 0],
  [180, '16', 1],
  [120, '16', 0],
];

/** Split a duration (ticks) into standard note values, longest first. */
export function decompose(dur) {
  const out = [];
  let left = dur;
  for (const [t, d, dots] of DURS) {
    while (left >= t) {
      out.push({ ticks: t, dur: d, dots });
      left -= t;
    }
  }
  return out;
}

const MODE_OFFSET = { lydian: 5, major: 0, mixolydian: 7, dorian: 2, minor: 9, phrygian: 4, locrian: 11 };
const FLAT_SPECS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb']);

/** Key signature (as a major key name VexFlow understands) for a key + scale, shifted by `semis`. */
export function keySignature(key, scale, semis = 0) {
  const pc = pitchClass(key);
  const parent = scale in MODE_OFFSET ? mod12(pc - MODE_OFFSET[scale]) : SCALES[scale]?.family === 'minor' ? mod12(pc + 3) : pc;
  const spec = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'][mod12(parent + semis)];
  return { spec, flats: FLAT_SPECS.has(spec) };
}

/** midi → VexFlow key, e.g. 61 → 'c#/4' (or 'db/4' with flats). */
export function vfKey(midi, flats) {
  const name = (flats ? FLAT_NAMES : SHARP_NAMES)[mod12(midi)].toLowerCase();
  return `${name}/${Math.floor(midi / 12) - 1}`;
}

/**
 * Lay out one line of music (melody, a piano hand, chord voicings…) into bars.
 * events: [{ tick, dur, pitches: number[], gtr?: [{ s, f }] }] in absolute ticks
 * bars:   [{ tick, length }]
 * cuts:   ticks where a new note value must start (chord changes), so symbols can attach
 * Returns per bar: [{ start, ticks, dur, dots, rest, pitches, gtr, tie, src }] (start relative to the bar)
 */
export function layoutLine(events, bars, cuts = []) {
  const sorted = [...events].sort((a, b) => a.tick - b.tick);
  return bars.map((bar) => {
    const b0 = bar.tick;
    const len = bar.length;
    // Clip and quantize the events that touch this bar.
    const items = [];
    for (const e of sorted) {
      if (e.tick + e.dur <= b0 || e.tick >= b0 + len) continue;
      let s = Math.round((Math.max(e.tick, b0) - b0) / GRID) * GRID;
      let end = Math.round((Math.min(e.tick + e.dur, b0 + len) - b0) / GRID) * GRID;
      end = Math.min(end, len);
      if (end <= s) end = Math.min(len, s + GRID);
      if (s >= len) continue;
      const continues = e.tick + e.dur > b0 + len; // tie into the next bar
      const prev = items[items.length - 1];
      if (prev && prev.s === s) {
        // same onset → one chord
        prev.pitches = [...new Set([...prev.pitches, ...e.pitches])].sort((a, b) => a - b);
        prev.gtr = [...(prev.gtr || []), ...(e.gtr || [])];
        prev.end = Math.max(prev.end, end);
        continue;
      }
      if (prev && prev.end > s) prev.end = s; // monophonic: a new note cuts the previous one
      items.push({ s, end, pitches: [...e.pitches].sort((a, b) => a - b), gtr: e.gtr, continues, src: e });
    }
    const barCuts = cuts.filter((t) => t > b0 && t < b0 + len).map((t) => Math.round((t - b0) / GRID) * GRID);

    // Walk the bar: rests in the gaps, notes split at cuts.
    const pieces = [];
    let t = 0;
    for (const it of items) {
      if (it.end <= it.s) continue;
      if (it.s > t) pieces.push({ s: t, e: it.s, rest: true });
      pieces.push({ s: it.s, e: it.end, rest: false, it });
      t = it.end;
    }
    if (t < len) pieces.push({ s: t, e: len, rest: true });

    const out = [];
    for (const p of pieces) {
      const bounds = [p.s, ...barCuts.filter((c) => c > p.s && c < p.e), p.e];
      for (let k = 0; k < bounds.length - 1; k++) {
        const parts = decompose(bounds[k + 1] - bounds[k]);
        let at = bounds[k];
        parts.forEach((part, j) => {
          const lastOfPiece = k === bounds.length - 2 && j === parts.length - 1;
          out.push({
            start: at,
            ...part,
            rest: p.rest,
            pitches: p.rest ? [] : p.it.pitches,
            gtr: p.rest ? null : p.it.gtr,
            tie: !p.rest && (!lastOfPiece || (p.it.continues && p.e === len)),
            src: p.rest ? null : p.it.src,
          });
          at += part.ticks;
        });
      }
    }
    return out;
  });
}

/**
 * Build the data for a notation view.
 * view: 'lead' | 'tab' | 'grand' | 'sax'
 */
export function buildScore(tl, song, { view = 'lead', sax = 'alto' } = {}) {
  const semis = view === 'sax' ? SAXES[sax].semis : 0;
  const key = KEYS[mod12(pitchClass(song.key) + song.transpose)];
  const ks = keySignature(key, song.scale, semis);
  const bars = tl.bars.map((b) => ({ tick: b.tick, length: b.length, meter: b.meter, inst: b.inst, bar: b.bar }));
  const chordTicks = tl.chords.map((c) => c.tick);
  const hasMelody = tl.melody.length > 0;

  const melodyEvents = tl.melody.map((n) => ({ tick: n.tick, dur: n.dur, pitches: [n.pitch + semis], gtr: n.gtr ? [n.gtr] : null }));
  const chordSpans = (pick) => tl.chords.map((c) => ({ tick: c.tick, dur: c.end - c.tick, pitches: pick(c).map((m) => m + semis), gtr: c.guitar ? c.guitar.notes.map((n) => ({ s: n.s, f: n.f })) : null }));

  const staves = [];
  if (view === 'grand') {
    const upper = hasMelody ? melodyEvents : chordSpans((c) => c.piano.rh);
    staves.push({ clef: 'treble', bars: layoutLine(upper, bars, chordTicks), chords: true });
    staves.push({ clef: 'bass', bars: layoutLine(chordSpans((c) => c.piano.lh), bars, chordTicks) });
  } else {
    const line = hasMelody ? melodyEvents : null;
    const avg = line && line.length ? line.reduce((a, e) => a + e.pitches[0], 0) / line.length : 67;
    const clef = avg < 55 ? 'bass' : 'treble';
    staves.push({ clef, bars: line ? layoutLine(line, bars, chordTicks) : bars.map((b) => slashBar(b)), chords: true, slashes: !line });
    if (view === 'tab') {
      // TAB of the melody, or of the chord voicings when there's no melody.
      const tabEvents = hasMelody ? melodyEvents.filter((e) => e.gtr) : chordSpans((c) => (c.guitar ? c.guitar.notes.map((n) => n.midi) : []));
      staves.push({ clef: 'tab', bars: layoutLine(tabEvents, bars, chordTicks) });
    }
  }

  // Chord symbols per bar (relative start), transposed for the sax view.
  const flats = ks.flats;
  const symbols = bars.map((b) =>
    tl.chords
      .filter((c) => c.tick >= b.tick && c.tick < b.tick + b.length)
      .map((c) => ({ start: Math.round((c.tick - b.tick) / GRID) * GRID, sym: semis ? transposeSymbol(c.sym, semis, flats) : c.sym })),
  );
  return { key: ks.spec, flats, bars, staves, symbols, hasMelody };
}

/** Rhythm slashes (one per beat unit) for bars without melody. */
function slashBar(bar) {
  const unit = (480 * 4) / bar.meter.den;
  const out = [];
  for (let t = 0; t < bar.length; t += unit) {
    const [p] = decompose(unit);
    out.push({ start: t, ...p, rest: false, slash: true, pitches: [71], gtr: null, tie: false });
  }
  return out;
}
