// Written music has repeats, endings and jumps. This works out the bars in the order they are played.
export interface Marks {
  start?: boolean; // a repeat starts here
  end?: number; // a repeat ends after this bar; play it this many times
  endings?: number[]; // only on these passes
  segno?: boolean;
  coda?: boolean; // the coda starts here
  toCoda?: 'before' | 'after'; // where to leave for the coda
  fine?: boolean; // stop after this bar, once we jumped
  jump?: Jump; // after this bar
}
export interface Jump { to: 'start' | 'segno'; until: 'coda' | 'fine' | 'end' | number } // a number: that ending

/** "D.C. al Coda", "D.S. al Fine", "D.C. al 2nd ending". */
export function readJump(text: string): Jump | null {
  const m = /^\s*(d\.?\s?c\.?|d\.?\s?s\.?|da capo|dal segno)(\s|$|al)/i.exec(text);
  if (!m) return null;
  const nth = /(\d)(st|nd|rd|th)/i.exec(text);
  return { to: /s/i.test(m[1]) ? 'segno' : 'start', until: /coda/i.test(text) ? 'coda' : /fine/i.test(text) ? 'fine' : nth ? +nth[1] : 'end' };
}

const MOST = 3000; // bars; a file with marks that make no sense must not go on forever

export function unroll(bars: Marks[]): number[] {
  const out: number[] = [];
  let from = 0; // where the current repeat starts
  let pass = 1;
  let jumped: Jump | null = null;
  const used = new Set<number>();
  /** The highest ending of the group of endings around this bar. */
  const last = (i: number) => {
    let n = 1;
    for (let k = i; k >= 0 && bars[k].endings; k--) n = Math.max(n, ...bars[k].endings!);
    for (let k = i; k < bars.length && (bars[k].endings || k === i); k++) n = Math.max(n, ...(bars[k].endings ?? [1]));
    return n;
  };
  /** The bar after a repeat may be the next ending. */
  const total = (i: number) => Math.max(bars[i].end ?? 1, bars[i].endings || bars[i + 1]?.endings ? last(bars[i].endings ? i : i + 1) : 1);
  let i = 0;
  while (i < bars.length && out.length < MOST) {
    const b = bars[i];
    if (i !== from && (b.start || (!b.endings && bars[i - 1]?.endings && pass > 1))) { from = i; pass = 1; }
    if (jumped?.until === 'coda' && b.toCoda === 'before') {
      const coda = bars.findIndex((x, k) => x.coda && k > i);
      if (coda < 0) break;
      [i, from, pass, jumped] = [coda, coda, 1, null];
      continue;
    }
    if (b.endings && !b.endings.includes(jumped ? (typeof jumped.until === 'number' ? jumped.until : last(i)) : pass)) { i++; continue; }
    out.push(i);
    if (jumped) {
      if (jumped.until === 'fine' && b.fine) break;
      if (typeof jumped.until === 'number' && b.endings && !bars[i + 1]?.endings?.includes(jumped.until)) break;
      if (jumped.until === 'coda' && b.toCoda === 'after') {
        const coda = bars.findIndex((x, k) => x.coda && k > i);
        if (coda < 0) break;
        [i, from, pass, jumped] = [coda, coda, 1, null];
        continue;
      }
    } else if (b.end && pass < total(i)) { pass++; i = from; continue; }
    if (b.end) { from = i + 1; if (!bars[i + 1]?.endings) pass = 1; }
    if (b.jump && !used.has(i)) {
      used.add(i);
      jumped = b.jump;
      i = b.jump.to === 'segno' ? Math.max(0, bars.findIndex((x) => x.segno)) : 0;
      [from, pass] = [i, 1];
      continue;
    }
    i++;
  }
  return out;
}
