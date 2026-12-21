// Chords as text: "Dm9 G13 | Cmaj9 | . . . A7". Bars are split by |, chords share a bar evenly,
// "." holds the previous chord, "%" repeats the previous bar and "-" means no chord.
import { groupStarts } from '@engine/song/model.js';
import { chordOf } from './compile';
import type { ChordAt, Meter } from './model';

export interface BarSpan { at: number; len: number; meter: Meter }

/** Where `n` equal slots start in a bar. Slots follow the meter's groups when the counts match. */
function slots(b: BarSpan, n: number): number[] {
  return n === b.meter.groups.length ? groupStarts(b.meter) : Array.from({ length: n }, (_, i) => Math.round((i * b.len) / n));
}

export function textToChords(text: string, barFor: (i: number) => BarSpan): { chords: ChordAt[]; bars: number; bad: string[] } {
  const cells = text.replace(/\n/g, '|').split('|').map((s) => s.trim());
  while (cells.length > 1 && !cells[cells.length - 1]) cells.pop();
  if (cells.length > 1 && !cells[0]) cells.shift();
  const chords: ChordAt[] = [];
  const bad: string[] = [];
  let prev: string[] = [];
  cells.forEach((cell, i) => {
    let tokens = cell.split(/\s+/).filter(Boolean);
    if (tokens.length === 1 && tokens[0] === '%') tokens = prev;
    prev = tokens;
    const b = barFor(i);
    const at = slots(b, tokens.length);
    tokens.forEach((t, k) => {
      if (t === '.') return;
      if (t === '-') return void chords.push({ at: b.at + at[k], sym: 'N.C.' });
      if (!chordOf(t)) return void bad.push(t);
      chords.push({ at: b.at + at[k], sym: t });
    });
  });
  return { chords, bars: cells.length, bad };
}

export function chordsToText(chords: ChordAt[], bars: BarSpan[]): string {
  return bars.map((b) => {
    const inside = chords.filter((c) => c.at >= b.at && c.at < b.at + b.len).sort((x, y) => x.at - y.at);
    if (!inside.length) return '.';
    const fits = (n: number) => { const s = slots(b, n); return inside.every((c) => s.some((x) => Math.abs(x - (c.at - b.at)) < 8)); };
    const n = [1, 2, 3, b.meter.groups.length, 4, 6, 8, b.meter.num, 16].find(fits) ?? 16;
    return slots(b, n).map((x) => { const c = inside.find((y) => Math.abs(y.at - b.at - x) < 8); return c ? (chordOf(c.sym) ? c.sym : '-') : '.'; }).join(' ');
  }).join(' | ');
}
