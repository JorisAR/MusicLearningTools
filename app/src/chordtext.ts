// Chords as text: "Dm9 G13 | Cmaj9 | . . . A7". Bars are split by |, chords share a bar evenly,
// "." holds the previous chord, "%" repeats the previous bar and "-" means no chord. In an empty bar the
// chords rest and the bass carries on ("_" does that inside a bar).
import { groupStarts } from '@engine/song/model.js';
import { chordOf } from './compile';
import { REST, type ChordAt, type Meter } from './model';

export interface BarSpan { at: number; len: number; meter: Meter }

/** Where `n` equal slots start in a bar. Slots follow the meter's groups when the counts match. */
function slots(b: BarSpan, n: number): number[] {
  return n === b.meter.groups.length ? groupStarts(b.meter) : Array.from({ length: n }, (_, i) => Math.round((i * b.len) / n));
}

export function textToChords(text: string, barFor: (i: number) => BarSpan): { chords: ChordAt[]; bars: number; bad: string[] } {
  // A line may start or end with a bar line, and so may the whole text: that is not an empty bar.
  const cells = text.trim().replace(/[^\S\n]*\|?[^\S\n]*\n\s*(\|(?!\s*\|))?/g, '|').split('|').map((s) => s.trim());
  if (cells.length > 1 && !cells[cells.length - 1]) cells.pop();
  if (cells.length > 1 && !cells[0]) cells.shift();
  const chords: ChordAt[] = [];
  const bad: string[] = [];
  let prev: string[] = [];
  cells.forEach((cell, i) => {
    let tokens = cell.split(/\s+/).filter(Boolean);
    if (tokens.length === 1 && tokens[0] === '%') tokens = prev;
    if (!tokens.length) tokens = ['_'];
    prev = tokens;
    const b = barFor(i);
    const at = slots(b, tokens.length);
    tokens.forEach((t, k) => {
      if (t === '.') return;
      if (t === '_') return void chords.push({ at: b.at + at[k], sym: REST });
      if (t === '-') return void chords.push({ at: b.at + at[k], sym: 'N.C.' });
      if (!chordOf(t)) return void bad.push(t);
      chords.push({ at: b.at + at[k], sym: t });
    });
  });
  return { chords, bars: cells.length, bad };
}

export function chordsToText(chords: ChordAt[], bars: BarSpan[]): string {
  const cells = bars.map((b) => {
    const inside = chords.filter((c) => c.at >= b.at && c.at < b.at + b.len).sort((x, y) => x.at - y.at);
    if (!inside.length) return '.';
    if (inside.length === 1 && inside[0].sym === REST && inside[0].at - b.at < 8) return '';
    const fits = (n: number) => { const s = slots(b, n); return inside.every((c) => s.some((x) => Math.abs(x - (c.at - b.at)) < 8)); };
    const n = [1, 2, 3, b.meter.groups.length, 4, 6, 8, b.meter.num, 16].find(fits) ?? 16;
    return slots(b, n).map((x) => { const c = inside.find((y) => Math.abs(y.at - b.at - x) < 8); return c ? (chordOf(c.sym) ? c.sym : c.sym === REST ? '_' : '-') : '.'; }).join(' ');
  });
  // An empty bar at either end needs its own bar line, or it would read as no bar at all.
  if (cells.length > 1 && !cells[0]) cells.unshift('');
  if (cells.length > 1 && !cells[cells.length - 1]) cells.push('');
  return cells.join(' | ').trim();
}
