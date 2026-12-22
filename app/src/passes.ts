// What a loop looks like on a timeline: its bars come round again and again, before and after the playhead.

export interface Loop { a: number; b: number }
/** A stretch of the song, drawn `shift` ticks later than where it is written. */
export interface Pass { from: number; to: number; shift: number }

/** The playhead goes round only while it's inside the loop. */
export const isLooping = (now: number, loop: Loop | null): loop is Loop => !!loop && loop.b - loop.a >= 60 && now >= loop.a && now < loop.b;

/** The stretches that fill the timeline from `lo` to `hi` as they will be heard, in order. Outside a loop that's the song itself. */
export function passes(now: number, lo: number, hi: number, loop: Loop | null): Pass[] {
  if (!isLooping(now, loop)) return [{ from: -Infinity, to: Infinity, shift: 0 }];
  const len = loop.b - loop.a;
  const out: Pass[] = [];
  for (let k = Math.floor((lo - loop.a) / len); loop.a + k * len < hi; k++) out.push({ from: loop.a, to: loop.b, shift: k * len });
  return out;
}

/** Where something from `start` to `end` shows in a pass, or null. Notes held into the loop start with it, as the player plays them. */
export function clipTo(p: Pass, start: number, end: number): [number, number] | null {
  const a = Math.max(start, p.from);
  const b = Math.min(end, p.to);
  if (b <= a || (start < p.from && b - a < 60)) return null;
  return [a + p.shift, b + p.shift];
}
