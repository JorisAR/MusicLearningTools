// EXPERIMENTAL optical music recognition, entirely in the browser.
// Handles clean, printed, single-line music (lead sheets, simple melodies):
//   staves → noteheads (filled / hollow) → pitch from position (+ clef & key signature)
//   rhythm: hollow+stem = half, hollow without stem = whole, filled = quarter,
//           filled with a beam or flag = eighth. Barlines split bars.
// Not handled: accidentals in the music, rests, ties, dots, tuplets, lyrics, multiple voices.
// The result is meant as a starting point to fix up in the piano roll.

import { PPQ } from './model.js';

// --- image basics ------------------------------------------------------------------------

/** RGBA ImageData → binary ink map (1 = dark) using Otsu's threshold. */
export function binarize(rgba, width, height) {
  const gray = new Uint8Array(width * height);
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const g = Math.round((0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) * a + 255 * (1 - a));
    gray[i] = g;
    hist[g]++;
  }
  // Otsu
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = gray.length - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) (best = between), (threshold = t);
  }
  // On a mostly white page Otsu can land among near-white greys; keep it in a sane range for print.
  threshold = Math.min(210, Math.max(170, threshold)); // keeps light-grey staff lines (some engravers draw them #999)
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) ink[i] = gray[i] <= threshold ? 1 : 0;
  return { ink, width, height };
}

function integral({ ink, width, height }) {
  const I = new Uint32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += ink[y * width + x];
      I[(y + 1) * (width + 1) + x + 1] = I[y * (width + 1) + x + 1] + row;
    }
  }
  const W = width + 1;
  return (x0, y0, x1, y1) => {
    x0 = Math.max(0, Math.min(width, Math.round(x0)));
    x1 = Math.max(0, Math.min(width, Math.round(x1)));
    y0 = Math.max(0, Math.min(height, Math.round(y0)));
    y1 = Math.max(0, Math.min(height, Math.round(y1)));
    if (x1 <= x0 || y1 <= y0) return 0;
    return I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
  };
}

// --- staves --------------------------------------------------------------------------------

/** Find 5-line staves: [{ top, spacing, lines: [y×5], left, right }]. */
export function findStaves(img) {
  const { ink, width, height } = img;
  const rows = new Float64Array(height);
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let x = 0; x < width; x++) n += ink[y * width + x];
    rows[y] = n / width;
  }
  // Candidate line rows: long horizontal ink. Merge adjacent rows into one line (centre).
  const lineRows = [];
  // Staff lines are the densest rows; compare to them rather than to the page width.
  const thresh = Math.max(0.08, Math.max(...rows) * 0.55);
  for (let y = 0; y < height; y++) {
    if (rows[y] < thresh) continue;
    const last = lineRows[lineRows.length - 1];
    if (last && y - last.end <= 1) (last.end = y), (last.sum += y), last.n++;
    else lineRows.push({ start: y, end: y, sum: y, n: 1 });
  }
  const ys = lineRows.map((l) => l.sum / l.n);
  // Group into runs of 5 with even spacing.
  const staves = [];
  for (let i = 0; i + 4 < ys.length; ) {
    const gaps = [1, 2, 3, 4].map((k) => ys[i + k] - ys[i + k - 1]);
    const avg = gaps.reduce((a, b) => a + b, 0) / 4;
    if (avg > 3 && gaps.every((g) => Math.abs(g - avg) < Math.max(1.5, avg * 0.2))) {
      const lines = ys.slice(i, i + 5);
      // Horizontal extent: where the top line actually has ink.
      const yTop = Math.round(lines[0]);
      let left = 0;
      let right = width - 1;
      while (left < width && !ink[yTop * width + left]) left++;
      while (right > 0 && !ink[yTop * width + right]) right--;
      staves.push({ top: lines[0], spacing: avg, lines, left, right });
      i += 5;
    } else i++;
  }
  return staves;
}

// --- noteheads --------------------------------------------------------------------------------

/**
 * Detect noteheads on a staff. Positions are half-spaces from the top line: 0 = top line,
 * 8 = bottom line, negative = above, >8 = below (ledger lines).
 * Returns [{ x, pos, filled, stem, beam }].
 */
export function findNoteheads(img, staff, sum = integral(img), { keySig = 0 } = {}) {
  const s = staff.spacing;
  // Detection window: a bit smaller than a notehead, so a head fills it at several x offsets.
  const hw = s * 0.5;
  const hh = s * 0.36;
  const found = [];
  // Skip the clef, key signature and time signature at the start of the staff.
  const startX = staff.left + s * (6.5 + Math.abs(keySig) * 1.4);
  for (let pos = -6; pos <= 14; pos++) {
    const cy = staff.top + (pos * s) / 2;
    let run = [];
    for (let x = startX; x < staff.right - hw; x += 1) {
      const area = 4 * hw * hh;
      const fill = sum(x - hw, cy - hh, x + hw, cy + hh) / area;
      // A notehead is short: if ink continues well beyond it on both sides, it's a beam or line.
      // (Tall side windows, so a slanted beam still counts as continuing.)
      const sideL = sum(x - hw * 2.2, cy - hh * 1.5, x - hw * 1.3, cy + hh * 1.5) / (hw * 0.9 * hh * 3);
      const sideR = sum(x + hw * 1.3, cy - hh * 1.5, x + hw * 2.2, cy + hh * 1.5) / (hw * 0.9 * hh * 3);
      // …and a beam that only starts here still runs solidly through one side's centre band.
      const bandL = sum(x - hw * 2, cy - hh * 0.6, x - hw * 1.2, cy + hh * 0.6) / (hw * 0.8 * hh * 1.2);
      const bandR = sum(x + hw * 1.2, cy - hh * 0.6, x + hw * 2, cy + hh * 0.6) / (hw * 0.8 * hh * 1.2);
      const beamLike = (sideL > 0.28 && sideR > 0.28) || Math.max(bandL, bandR) > 0.75;
      const filled = fill > 0.72 && !beamLike;
      // Hollow heads: a full-size window with an outline but an empty core. The core is measured
      // above and below the centre row so a staff line through the head doesn't count as ink.
      let hollow = false;
      if (!filled) {
        const HW = s * 0.66;
        const HH = s * 0.46;
        const cw = HW * 0.38;
        const gap = Math.max(1, s * 0.12);
        const ch = HH * 0.6;
        const core = (sum(x - cw, cy - ch, x + cw, cy - gap) + sum(x - cw, cy + gap, x + cw, cy + ch)) / (2 * cw * 2 * (ch - gap));
        // Engraved half notes have a thin, slanted hole, so the core is only partly empty.
        hollow = fill > 0.4 && core < 0.45 && ringScore(sum, x, cy, HW, HH) > 0.5 && topBottom(sum, x, cy, HW, HH) > 0.4 && !beamLike;
      }
      if (filled || hollow) run.push({ x, fill, filled });
      else if (run.length) {
        flush(run, pos);
        run = [];
      }
    }
    if (run.length) flush(run, pos);
  }
  function flush(run, pos) {
    // Needs some width (a stem or barline alone is too narrow for a head).
    if (run.some((r) => r.filled) && run[run.length - 1].x - run[0].x < s * 0.25) return;
    const best = run.reduce((a, b) => (b.fill > a.fill ? b : a));
    const mid = run[Math.floor(run.length / 2)];
    found.push({ x: mid.x, pos, filled: best.filled, score: best.filled ? best.fill : 0.6 });
  }
  // A head spans two neighbouring positions (line + space); keep the best per x.
  found.sort((a, b) => b.score - a.score);
  const heads = [];
  for (const f of found) {
    const clash = heads.find((h) => Math.abs(h.x - f.x) < s * 0.9 && Math.abs(h.pos - f.pos) < 2);
    if (!clash) heads.push(f);
  }
  // Ledger-line false positives: a "head" sitting on staff lines only, with nothing else. Drop
  // heads that are mostly staff line (very flat ink profile).
  const out = heads.filter((h) => {
    const cy = staff.top + (h.pos * s) / 2;
    const above = sum(h.x - hw, cy - hh, h.x + hw, cy - hh * 0.3);
    const below = sum(h.x - hw, cy + hh * 0.3, h.x + hw, cy + hh);
    return above > 0 && below > 0;
  });
  for (const h of out) {
    const cy = staff.top + (h.pos * s) / 2;
    const stem = findStem(sum, h.x, cy, s);
    h.stem = stem?.dir ?? null;
    h.stemX = stem?.x;
    h.tip = stem?.tip;
    h.beam = stem ? beamOrFlag(sum, stem, cy, s, staff.lines) : false;
  }
  // Beams: two neighbouring stems whose tips are joined by ink along the straight line between them.
  const stemmed = out.filter((h) => h.stem && h.tip != null && h.filled).sort((a, b) => a.x - b.x);
  for (let i = 0; i + 1 < stemmed.length; i++) {
    const a = stemmed[i];
    const b = stemmed[i + 1];
    if (a.stem !== b.stem || b.x - a.x > s * 8) continue;
    let hits = 0;
    const N = 12;
    for (let k = 1; k < N; k++) {
      const x = a.stemX + ((b.stemX - a.stemX) * k) / N;
      const y = a.tip + ((b.tip - a.tip) * k) / N;
      const inward = a.stem === 'up' ? 1 : -1;
      // the beam is a thick band hanging from the tips towards the heads
      // (thick: a staff line crossing the band is only a pixel or two tall)
      const top = Math.min(y - s * 0.25, y + inward * s * 0.7);
      const bot = Math.max(y - s * 0.25, y + inward * s * 0.7);
      if (sum(Math.round(x), top, Math.round(x) + 1, bot) >= s * 0.3) hits++;
    }
    if (hits >= N - 2) a.beam = b.beam = true;
  }

  // Hollow shapes at the height of a nearby beam are pieces of the beam, not half notes.
  const beamed = out.filter((h) => h.beam && h.tip != null);
  const clean = out.filter((h) => {
    if (h.filled) return true;
    const cy = staff.top + (h.pos * s) / 2;
    return !beamed.some((b) => Math.abs(b.x - h.x) < s * 3 && Math.abs(cy - b.tip) < s * 1.4);
  });
  return clean.sort((a, b) => a.x - b.x || a.pos - b.pos);
}

/** Ink in both the top and bottom bands of a head (real hollow heads are thickest there). */
function topBottom(sum, x, cy, hw, hh) {
  const t = sum(x - hw * 0.5, cy - hh, x + hw * 0.5, cy - hh * 0.55) / (hw * hh * 0.45);
  const b = sum(x - hw * 0.5, cy + hh * 0.55, x + hw * 0.5, cy + hh) / (hw * hh * 0.45);
  return Math.min(t, b);
}

function ringScore(sum, x, cy, hw, hh) {
  // Ink around the outline of a hollow head. Engraved half-note heads are tilted ovals with
  // thin sides and thick top/bottom, so it's enough for three of the four sides to have ink.
  const l = sum(x - hw, cy - hh * 0.5, x - hw * 0.6, cy + hh * 0.5) / (hw * 0.4 * hh);
  const r = sum(x + hw * 0.6, cy - hh * 0.5, x + hw, cy + hh * 0.5) / (hw * 0.4 * hh);
  const t = sum(x - hw * 0.5, cy - hh, x + hw * 0.5, cy - hh * 0.55) / (hw * hh * 0.45);
  const b = sum(x - hw * 0.5, cy + hh * 0.55, x + hw * 0.5, cy + hh) / (hw * hh * 0.45);
  return [l, r, t, b].sort((a, c) => a - c)[1];
}

/** A vertical stem next to a head: scan columns on both sides for a long, thin vertical run. */
function findStem(sum, x, cy, s) {
  const len = s * 2.6;
  let best = null;
  for (let dx = s * 0.3; dx <= s * 1.1; dx += 1)
    for (const side of [1, -1]) {
      const sx = Math.round(x + side * dx);
      const up = sum(sx, cy - len, sx + 1, cy - s * 0.5) / (len - s * 0.5);
      const down = sum(sx, cy + s * 0.5, sx + 1, cy + len) / (len - s * 0.5);
      for (const [dir, v] of [
        ['up', up],
        ['down', down],
      ])
        if (v > 0.85 && (!best || v > best.v)) best = { dir, x: sx, v };
    }
  if (!best) return null;
  // Follow the stem to its tip (stems under a slanted beam have different lengths).
  const step = best.dir === 'up' ? -1 : 1;
  let y = cy + step * s * 0.5;
  let gap = 0;
  let tip = y;
  for (let k = 0; k < s * 7 && gap < 3; k++, y += step) {
    if (sum(best.x - 1, y, best.x + 2, y + 1) > 0) (tip = y), (gap = 0);
    else gap++;
  }
  best.tip = tip;
  return best;
}

/** A flag (or beam) at the stem's tip: ink leaving the stem near its end, ignoring staff lines. */
function beamOrFlag(sum, stem, cy, s, lines = []) {
  const inward = stem.dir === 'up' ? 1 : -1; // flags hang from the tip towards the head
  const y0 = Math.min(stem.tip, stem.tip + inward * s * 1.3);
  const y1 = Math.max(stem.tip, stem.tip + inward * s * 1.3);
  const box = (x0, x1) => {
    let ink = sum(x0, y0, x1, y1);
    let area = (x1 - x0) * (y1 - y0);
    for (const ly of lines)
      if (ly >= y0 - 2 && ly <= y1 + 2) {
        const a = Math.max(y0, ly - 1.5);
        const b = Math.min(y1, ly + 2);
        if (b > a) (ink -= sum(x0, a, x1, b)), (area -= (x1 - x0) * (b - a));
      }
    return area > 0 ? ink / area : 0;
  };
  const right = box(stem.x + 3, stem.x + 3 + s * 1.4);
  const left = box(stem.x - 2 - s * 1.4, stem.x - 2);
  return Math.max(left, right) > 0.1;
}

/** Barlines: thin vertical lines spanning exactly the staff. Returns x positions. */
export function findBarlines(img, staff, sum = integral(img)) {
  const s = staff.spacing;
  const top = staff.lines[0];
  const bottom = staff.lines[4];
  const xs = [];
  for (let x = staff.left + s * 2; x <= staff.right; x++) {
    const col = sum(x, top, x + 1, bottom) / (bottom - top);
    const side = (sum(x - s * 0.6, top, x - s * 0.3, bottom) + sum(x + s * 0.3, top, x + s * 0.6, bottom)) / (2 * (bottom - top) * s * 0.3);
    const beyond = sum(x, top - s * 1.5, x + 1, top - s * 0.5) / s + sum(x, bottom + s * 0.5, x + 1, bottom + s * 1.5) / s;
    if (col > 0.95 && side < 0.45 && beyond < 0.6) {
      if (!xs.length || x - xs[xs.length - 1] > s) xs.push(x);
    }
  }
  return xs;
}

// --- pitches & rhythm -----------------------------------------------------------------------

const TREBLE_TOP = { step: 3, octave: 5 }; // F5 on the top line (steps: C=0 … B=6)
const BASS_TOP = { step: 5, octave: 3 }; // A3
const STEP_PC = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F

/** Staff position → midi, applying a key signature (positive = sharps, negative = flats). */
export function positionToMidi(pos, clef = 'treble', keySig = 0) {
  const top = clef === 'bass' ? BASS_TOP : TREBLE_TOP;
  const idx = top.octave * 7 + top.step - pos; // diatonic index, going down as pos grows
  const step = ((idx % 7) + 7) % 7;
  const octave = Math.floor(idx / 7);
  let midi = (octave + 1) * 12 + STEP_PC[step];
  if (keySig > 0 && SHARP_ORDER.slice(0, keySig).includes(step)) midi++;
  if (keySig < 0 && FLAT_ORDER.slice(0, -keySig).includes(step)) midi--;
  return midi;
}

/**
 * Full pipeline on a binarized page. Returns { staves, events, notes } where notes are
 * [{ tick, dur, pitch }] in reading order (staff by staff).
 */
export function readScore(img, { clef = 'treble', keySig = 0 } = {}) {
  const sum = integral(img);
  const staves = findStaves(img);
  const notes = [];
  const debug = [];
  let tick = 0;
  for (const staff of staves) {
    const heads = findNoteheads(img, staff, sum, { keySig });
    const bars = findBarlines(img, staff, sum);
    // Group heads at (nearly) the same x into chords.
    const groups = [];
    for (const h of heads) {
      const g = groups[groups.length - 1];
      if (g && Math.abs(g.x - h.x) < staff.spacing * 0.8) g.heads.push(h);
      else groups.push({ x: h.x, heads: [h] });
    }
    // Sharps/flats of the key signature and time-signature digits read as hollow shapes near
    // the start of the staff: ignore hollow candidates there until the first filled note.
    const headerEnd = staff.left + staff.spacing * (12 + Math.abs(keySig) * 1.4);
    const firstFilled = groups.findIndex((g) => g.heads.some((h) => h.filled));
    for (let gi = groups.length - 1; gi >= 0; gi--)
      if (gi < firstFilled && groups[gi].x < headerEnd && groups[gi].heads.every((h) => !h.filled)) groups.splice(gi, 1);
    for (const g of groups) {
      // Time-signature digits look like a stack of stemless hollow heads: skip those.
      if (g.heads.length >= 3 && g.heads.every((h) => !h.filled && !h.beam)) continue;
      const lead = g.heads[0];
      const filled = g.heads.some((h) => h.filled);
      const stem = g.heads.some((h) => h.stem);
      const beam = g.heads.some((h) => h.beam);
      const dur = !filled ? (stem ? PPQ * 2 : PPQ * 4) : beam ? PPQ / 2 : PPQ;
      for (const h of g.heads) notes.push({ tick, dur, pitch: positionToMidi(h.pos, clef, keySig) });
      debug.push({ staff, x: g.x, positions: g.heads.map((h) => h.pos), dur, filled, stem: lead.stem, beam });
      tick += dur;
    }
    debug.push(...bars.map((x) => ({ staff, x, barline: true })));
  }
  return { staves, events: debug, notes };
}

/** Debug: detector measurements at a point (used while tuning on real scores). */
export function probe(img, staff, x, pos) {
  const sum = integral(img);
  const s = staff.spacing;
  const cy = staff.top + (pos * s) / 2;
  const hw = s * 0.5;
  const hh = s * 0.36;
  const HW = s * 0.66;
  const HH = s * 0.46;
  const cw = HW * 0.38;
  const gap = Math.max(1, s * 0.12);
  const ch = HH * 0.6;
  return {
    fill: sum(x - hw, cy - hh, x + hw, cy + hh) / (4 * hw * hh),
    core: (sum(x - cw, cy - ch, x + cw, cy - gap) + sum(x - cw, cy + gap, x + cw, cy + ch)) / (2 * cw * 2 * (ch - gap)),
    ring: ringScore(sum, x, cy, HW, HH),
  };
}
