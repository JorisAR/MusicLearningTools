/** Tap a beat: call it on every tap. Gives the tempo from the second tap on; a pause of two seconds starts over. */
export function tapTempo(clock = () => performance.now()): () => number | null {
  let taps: number[] = [];
  return () => {
    const now = clock();
    if (now - (taps[taps.length - 1] ?? -Infinity) > 2000) taps = [];
    taps.push(now);
    if (taps.length > 6) taps.shift();
    return taps.length > 1 ? Math.round(60000 / ((now - taps[0]) / (taps.length - 1))) : null;
  };
}
