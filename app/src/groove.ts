// Plays the drum, bass and chord styles in playbook.ts.
// In other meters each group of the bar plays one beat's worth of steps, so every style fits every
// meter. Everything is worked out from the bar number, so a song sounds the same each time.
// A pattern's seed chooses between a style's versions; seed 0 is the plain one.
import { groupStarts } from '@engine/song/model.js';
import { generateBass, BASS_STYLES as OLD_BASS } from '@engine/song/generate/bass.js';
import { compBar, COMP_RHYTHMS as OLD_COMP } from '@engine/song/generate/comp.js';
import { barLen, type BeatOnly, type Level, type Meter } from './model';
import { GROOVES, LINES, COMPS, TIME, type Groove } from './playbook';

const STEP = 120;

/** Same number in, same number out: 0 to 1. */
export function chance(bar: number, salt: number): number {
  let x = Math.imul(bar + 1, 374761393) + Math.imul(salt, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

interface Step { at: number; from: number; extra: boolean }
const stepCache = new Map<string, Step[]>();
/** Each sixteenth of a bar and the step of the written pattern it plays. */
function stepsOf(m: Meter): Step[] {
  const key = `${m.num}/${m.den}:${m.groups}`;
  if (stepCache.has(key)) return stepCache.get(key)!;
  const starts: number[] = groupStarts(m);
  const out = starts.flatMap((s, group) => {
    const len = (starts[group + 1] ?? barLen(m)) - s;
    return Array.from({ length: Math.max(1, Math.round(len / STEP)) }, (_, k) => ({ at: s + k * STEP, from: (group % 4) * 4 + (k < 4 ? k : k % 2 ? 3 : 2), extra: k >= 4 }));
  });
  stepCache.set(key, out);
  return out;
}
/** A pattern's character for this step. Two-bar patterns alternate. */
const read = (p: string, bar: number, s: Step) => p[(p.length > 16 ? (bar % 2) * 16 : 0) + s.from] ?? '.';

// --- drums -----------------------------------------------------------------------------------

/** The groove as a seed plays it. */
const seeded = new Map<string, Groove>();
const SIDESTICK = new Set(['rock', 'motown', 'soul', 'popballad', 'reggaeton', 'halftime']);
/** A drummer holding back stays on the closed hi-hat, sometimes with a side stick. Going all out opens up to the ride or an open hi-hat. */
function leveled(style: string, g: Groove, level: Level, seed: number): Groove {
  if (g.swung || (g.soft ?? 0) > 0.5 || level === 1) return g;
  const parts = { ...g.parts };
  if (!level) {
    for (const v of ['hatOpen', 'ride']) {
      if (parts[v] && !parts.hat) parts.hat = parts[v].replace(/[2-9]/g, (d) => String(+d - 1));
      delete parts[v];
    }
    if (SIDESTICK.has(style) && parts.snare && !parts.rim && chance(seed, 140) < 0.3) { parts.rim = parts.snare; delete parts.snare; }
  } else if (parts.hat && !parts.ride && !parts.hatOpen && !g.soft) {
    const eighths = parts.hat.replace(/./g, (c, i: number) => (i % 2 ? '.' : c));
    if (chance(seed, 141) < 0.55) parts.ride = eighths;
    else parts.hatOpen = eighths.replace(/./g, (c, i: number) => (i % 4 ? '.' : c === '.' ? '6' : c));
    delete parts.hat;
  }
  return { ...g, parts };
}
function grooveOf(style: string, seed: number): Groove | undefined {
  const g = GROOVES[style];
  if (!g || !seed) return g;
  const key = `${style}:${seed}`;
  if (seeded.has(key)) return seeded.get(key);
  const parts = { ...g.parts };
  let salt = 40;
  const draw = <T,>(list: T[], odds: number): T | null => (chance(seed, ++salt) < odds && list.length ? list[Math.floor(chance(seed, salt + 50) * list.length)] : null);
  const top = draw(g.tops ?? [], 0.5);
  if (top) {
    for (const v of Object.keys(parts)) if (TIME.has(v)) delete parts[v];
    Object.assign(parts, top);
  }
  for (const [voice, list] of Object.entries(g.alt ?? {})) {
    const p = draw(list, list.length / (list.length + 1));
    if (p && parts[voice]) parts[voice] = p;
  }
  Object.assign(parts, draw(g.perc ?? [], 0.55));
  // Sometimes one more kick, off the beat, so two seeds rarely share a groove.
  const spot = [3, 6, 7, 10, 11, 14][Math.floor(chance(seed, 130) * 6)];
  if (parts.kick && !g.swung && chance(seed, 131) < 0.4 && parts.kick[spot] === '.') parts.kick = parts.kick.slice(0, spot) + '6' + parts.kick.slice(spot + 1);
  const out = { ...g, parts };
  if (seeded.size > 500) seeded.clear();
  seeded.set(key, out);
  return out;
}
export const DRUM_STYLES: Record<string, string> = Object.fromEntries(Object.entries(GROOVES).map(([k, g]) => [k, g.label]));

// s snare, h high tom, l low tom, k kick. Two beats each; a one-beat fill uses the second half.
const FILLS = ['s.s.hhll', 'ssshhhll', 's..s..hl', 'k.sshhll', 's.hhs.ll', 'k.s.k.ss', 'sshlsshl', '....ssss'];
const SWUNG_FILLS = ['s.s.h.l.', 's...h.l.', '..s.s.l.', 's.h.h.l.', '..h...s.'];
const FILL_VOICE: Record<string, string> = { s: 'snare', h: 'tomHigh', l: 'tomLow', k: 'kick' };

export interface BeatFeel { fills: number; busy: number; seed?: number; only?: BeatOnly; level?: Level }
export interface DrumHit { at: number; voice: string; vel: number }

/** What takes a stick, the most important first. Two hands play two of these at once; shakers and congas are someone else's. */
const STICKS = ['crash', 'snare', 'tomLow', 'tomHigh', 'rim', 'hatOpen', 'ride', 'bell', 'hat', 'ghost'];
function twoHands(bar: Map<string, DrumHit>) {
  const at = new Map<number, string[]>();
  for (const [key, h] of bar) if (STICKS.includes(h.voice)) at.set(h.at, [...(at.get(h.at) ?? []), key]);
  for (const keys of at.values()) if (keys.length > 2) keys.sort((a, b) => STICKS.indexOf(bar.get(a)!.voice) - STICKS.indexOf(bar.get(b)!.voice)).slice(2).forEach((k) => bar.delete(k));
}

/**
 * A run of bars in one meter.
 * @param first  number of the first bar in the song, which decides the variations
 * @param ends   true for a bar that finishes a part of the song
 */
export function drumLine(m: Meter, style: string, bars: number, first: number, feel: BeatFeel, ends: (i: number) => boolean): DrumHit[] {
  const seed = feel.seed ?? 0;
  const level = feel.level ?? 1;
  const written = grooveOf(style, seed);
  if (!written) return [];
  const g = leveled(style, written, level, seed);
  const busy = level === 1 ? feel.busy : level ? Math.min(2, feel.busy + 1) : 0;
  const out: DrumHit[] = [];
  const steps = stepsOf(m);
  const len = barLen(m);
  const starts: number[] = groupStarts(m);
  const soft = g.soft ?? 0;
  if (feel.only === 'hit') return Array.from({ length: bars }, (_, i) => [{ at: i * len, voice: 'kick', vel: Math.round(112 - soft * 40) }, { at: i * len, voice: 'crash', vel: Math.round(104 - soft * 45) }]).flat();
  const time = feel.only === 'time';
  const filling = feel.only === 'fill';
  let crash = !time && !filling && level > 0;
  for (let i = 0; i < bars; i++) {
    const n = first + i;
    const luck = n + seed * 1009;
    const base = i * len;
    const part = ends(i);
    const fill = filling || (!time && feel.fills > 0 && bars > 1 && (part || (i + 1) % feel.fills === 0));
    const long = starts.length > 2 && (filling || soft < 0.6) && (part || filling || chance(luck, 5) > 0.6);
    const fillFrom = fill ? starts[Math.max(starts.length > 1 ? 1 : 0, starts.length - (long ? 2 : 1))] : len;
    const bar = new Map<string, DrumHit>();
    const put = (at: number, voice: string, vel: number, salt: number) =>
      bar.set(`${at}:${voice}`, { at: base + at, voice, vel: Math.max(12, Math.min(127, Math.round(vel * (0.94 + 0.12 * chance(n * 64 + at / STEP, salt))))) });
    const crashNow = crash && soft < 0.7;
    if (crashNow) put(0, 'crash', 96 - soft * 45, 1);

    Object.entries(g.parts).forEach(([voice, p], v) => {
      if (time && !TIME.has(voice)) return;
      for (const s of steps) {
        const d = +read(p, n, s);
        if (!d || (s.extra && !TIME.has(voice)) || (s.at >= fillFrom && voice !== 'kick' && voice !== 'pedal')) continue;
        if (crashNow && s.at === 0 && TIME.has(voice)) continue;
        put(s.at, voice, 8 + d * 13, v + 2);
      }
    });
    if (busy > 0 && !time) Object.entries(g.busy ?? {}).forEach(([voice, p], v) => {
      const odds = busy > 1 ? 0.75 : 0.32;
      for (const s of steps) {
        const d = +read(p, n, s);
        if (!d || s.extra || s.at >= fillFrom || bar.has(`${s.at}:${voice}`) || chance(luck * 16 + s.from, 20 + v) > odds) continue;
        if (voice === 'hatOpen') bar.delete(`${s.at}:hat`); // opens instead of the closed one
        if (voice === 'ghost' && bar.has(`${s.at}:snare`)) continue;
        put(s.at, voice, 8 + d * 13, v + 30);
      }
    });
    if (fill) {
      const list = g.swung ? SWUNG_FILLS : FILLS;
      const shape = list[Math.floor(chance(luck, 7) * list.length)];
      const size = Math.round((len - fillFrom) / STEP);
      for (let k = 0; k < size; k++) {
        const voice = FILL_VOICE[shape[size >= 8 ? k % 8 : (4 + k) % 8]];
        if (voice) put(fillFrom + k * STEP, voice, (66 + (k / size) * 42) * (1 - soft * 0.5), 9);
      }
    }
    twoHands(bar);
    out.push(...bar.values());
    crash = level > 0 && fill && (part || chance(luck, 11) > 0.35);
  }
  return out.sort((a, b) => a.at - b.at);
}

// --- bass --------------------------------------------------------------------------------------

/** A riff made up from a seed: a one-bar idea, and an answer that ends differently. */
function riff(seed: number, grid: 1 | 2): string {
  const bar = (part: number) => {
    const out = Array(16).fill('.');
    for (let i = 0; i < 16; i += grid) {
      const strong = i % 4 === 0 ? 0.42 : i % 2 === 0 ? 0.5 : 0.26;
      const half = i < 8 ? 0 : part;
      const c = chance(seed * 32 + i, 60 + half);
      if (c < strong) out[i] = '8R75R7538R5'[Math.floor(chance(seed * 32 + i, 70 + half) * 11)];
      else if (c > 0.86) out[i] = '-';
    }
    out[0] = 'R';
    if (chance(seed, 80) > 0.4) out[1] = out[2] = '.';
    if (part) out[14] = 'a';
    return out.join('');
  };
  return bar(0) + bar(1);
}
const MADE: Record<string, [label: string, grid: 1 | 2]> = { riff8: ['Made-up riff, eighths', 2], riff16: ['Made-up riff, sixteenths', 1] };
export const BASS_STYLES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(OLD_BASS as Record<string, string>).filter(([k]) => k !== 'none')),
  ...Object.fromEntries(Object.entries(LINES).map(([k, v]) => [k, v[0]])),
  ...Object.fromEntries(Object.entries(MADE).map(([k, v]) => [k, v[0]])),
};

export interface RelSpan { at: number; end: number; chord: any }
export interface LineNote { at: number; dur: number; pitch: number; vel: number }

export function bassLine(m: Meter, bars: number, spans: RelSpan[], style: string, first: number, seed = 0): LineNote[] {
  if (style === 'walking') return walk(m, bars, spans, first, seed);
  const lines = LINES[style]?.slice(1);
  const line = MADE[style] ? riff(seed + 1, MADE[style][1]) : lines?.[seed ? Math.floor(chance(seed, 6) * lines.length) : 0];
  if (!line) return generateBass(m, bars, spans, style);
  if (!spans.length) return [];
  const len = barLen(m);
  const total = bars * len;
  const events = new Map<number, string>();
  for (let b = 0; b < bars; b++) for (const s of stepsOf(m)) {
    const c = s.extra ? '.' : read(line, first + b, s);
    if (c !== '.') events.set(b * len + s.at, c);
  }
  for (const s of spans) if (s.at < total) events.set(s.at, 'R'); // a new chord starts on its root
  const list = [...events].sort((a, b) => a[0] - b[0]);
  // Lowest root, from low E upwards.
  const low = (ch: any) => 28 + ((((ch.bassPc ?? ch.rootPc) - 28) % 12) + 12) % 12;
  const out: LineNote[] = [];
  let k = 0;
  list.forEach(([at, c], i) => {
    while (k < spans.length - 1 && spans[k].end <= at) k++;
    const span = spans[k];
    if (c === '-' || at < span.at || at >= span.end) return;
    const root = low(span.chord);
    const tone = (end: string, or: number) => {
      const t = span.chord.tones.find((x: any) => x.token.endsWith(end));
      return root + (t ? (t.pc - (root % 12) + 12) % 12 : or);
    };
    let pitch = root;
    if (c === '3') pitch = tone('3', 0);
    else if (c === '5') pitch = tone('5', 7);
    else if (c === '6') pitch = root + 9;
    else if (c === '7') pitch = tone('7', 12);
    else if (c === '8') pitch = root + 12;
    else if (c === 'a') {
      const next = spans[k + 1];
      const to = next && next.at - at <= 480 ? low(next.chord) : root;
      pitch = to + (chance(first * 64 + i, 3) > 0.5 && to > 28 ? -1 : 1);
    }
    const stop = Math.min(list[i + 1]?.[0] ?? total, span.end, total);
    out.push({ at, dur: Math.max(50, (stop - at) * 0.92), pitch, vel: Math.round((at % len === 0 ? 98 : c === 'R' ? 90 : 82) * (0.95 + 0.1 * chance(first * 64 + i, 4))) });
  });
  return out;
}

/** Bass styles that sit with the kick drum. Walking, latin and reggae lines have a rhythm of their own. */
const WITH_KICK = new Set(['riff8', 'riff16', 'funk', 'slappop', 'pushing', 'soul', 'vamp', 'open', 'roots', 'motown', 'drive', 'octaves8', 'synco']);
const MOVES = new Set(['riff8', 'riff16', 'funk', 'slappop', 'pushing', 'soul', 'vamp', 'open', 'roots', 'synco']); // steady lines only lean on it
/** A bass line that listens to the kick: notes move onto it, holes get filled, and what they play together is louder. */
export function lockToKick(line: LineNote[], kicks: number[], style: string, keep: number[] = []): LineNote[] {
  if (!WITH_KICK.has(style) || !kicks.length || !line.length) return line;
  const on = new Set(kicks);
  const fixed = new Set(keep); // where chords begin
  let out = line.map((n) => ({ ...n }));
  if (MOVES.has(style)) {
    const taken = new Set(out.map((n) => n.at));
    for (const k of kicks) {
      if (taken.has(k)) continue;
      const near = out.find((n) => Math.abs(n.at - k) === STEP && !on.has(n.at) && !fixed.has(n.at));
      if (near) { taken.delete(near.at); near.dur = Math.max(50, near.dur + near.at - k); near.at = k; taken.add(k); continue; }
      const i = out.findLastIndex((n) => n.at < k);
      const next = out[i + 1]?.at ?? Infinity;
      if (i < 0 || k - out[i].at < STEP * 2 || next - k < STEP * 2) continue;
      out.splice(i + 1, 0, { at: k, dur: Math.min(STEP * 1.8, next - k), pitch: out[i].pitch, vel: 80 });
      taken.add(k);
    }
    out.sort((a, b) => a.at - b.at);
    out = out.filter((n, i) => !i || n.at !== out[i - 1].at);
  }
  out.forEach((n, i) => {
    const next = out[i + 1];
    if (next) n.dur = Math.max(30, Math.min(n.dur, next.at - n.at));
    n.vel = Math.max(1, Math.min(127, Math.round(n.vel * (on.has(n.at) ? 1.07 : 0.93))));
  });
  return out;
}

/** A walking line: chord tones that keep moving one way for a while, stepping into each new chord. */
function walk(m: Meter, bars: number, spans: RelSpan[], first: number, seed: number): LineNote[] {
  if (!spans.length) return [];
  const len = barLen(m);
  const total = bars * len;
  const times = new Set(spans.filter((s) => s.at < total).map((s) => s.at));
  const starts: number[] = groupStarts(m);
  for (let b = 0; b < bars; b++) for (const g of starts) times.add(b * len + g);
  const list = [...times].sort((a, b) => a - b);
  const luck = (i: number, salt: number) => chance(first * 64 + i + seed * 1009, salt);
  const near = (pc: number, to: number) => { // the closest place to play a note, between low E and high D
    const up = to + ((((pc - to) % 12) + 12) % 12);
    const best = up - to > 6 ? up - 12 : up;
    return best < 28 ? best + 12 : best > 50 ? best - 12 : best;
  };
  const out: LineNote[] = [];
  let k = 0;
  let prev = 36;
  let dir = 1;
  list.forEach((at, i) => {
    while (k < spans.length - 1 && spans[k].end <= at) k++;
    const span = spans[k];
    if (at < span.at || at >= span.end) return;
    const stop = Math.min(list[i + 1] ?? total, span.end);
    const ch = span.chord;
    const root = ch.bassPc ?? ch.rootPc;
    const next = spans[k + 1];
    const target = next && next.at <= stop ? next.chord.bassPc ?? next.chord.rootPc : at % len >= starts[starts.length - 1] ? root : null;
    let pitch: number;
    if (at === span.at) pitch = near(root, prev);
    else if (target != null) { // a half step away, or the fifth of what's coming
      const goal = near(target, prev + dir * 2);
      const from = luck(i, 31);
      pitch = from < 0.4 ? goal - 1 : from < 0.75 ? goal + 1 : goal + (goal > 40 ? -5 : 7);
    } else {
      const tones = ch.tones.filter((t: any) => /^(b?3|[b#]?5|b{0,2}7|6|4)$/.test(t.token)).map((t: any) => near(t.pc, prev + dir * 3));
      const all = [...tones, near((root + 2) % 12, prev + dir * 2)].filter((p) => p !== prev && Math.abs(p - prev) < 9);
      pitch = all.length ? all[Math.floor(luck(i, 32) * all.length)] : near(root, prev);
    }
    if (pitch < 28) pitch += 12;
    if (pitch > 50) pitch -= 12;
    if (pitch > 46) dir = -1;
    else if (pitch < 33) dir = 1;
    else if (luck(i, 33) > 0.8) dir = -dir;
    out.push({ at, dur: (stop - at) * 0.93, pitch, vel: Math.round((at === span.at ? 94 : 84) * (0.94 + 0.12 * luck(i, 34))) });
    if (stop - at >= 480 && luck(i, 35) > 0.9) out.push({ at: at + (stop - at) / 2, dur: (stop - at) * 0.4, pitch, vel: 58 }); // a skip
    prev = pitch;
  });
  return out;
}

// --- chords -------------------------------------------------------------------------------------

const MADE_COMP: Record<string, string> = { made: 'Made-up rhythm', arpMade: 'Made-up picking' };
/** A rhythm made up from a seed: two bars that share their first half. */
function madeRhythm(seed: number, bar: number): string {
  const density = 0.22 + chance(seed, 81) * 0.3;
  const out = Array(16).fill(chance(seed, 82) > 0.5 ? '-' : '.');
  for (let i = 0; i < 16; i++) {
    const half = i < 8 ? 0 : bar % 2;
    const w = i % 4 === 0 ? 1 : i % 2 === 0 ? 1.4 : chance(seed, 83) > 0.5 ? 0.8 : 0;
    if (chance(seed * 32 + i, 84 + half) < density * w) out[i] = String(5 + Math.floor(chance(seed * 32 + i, 86) * 3));
  }
  if (!out.some((x) => x > '0')) out[0] = '7';
  return out.join('');
}
export const COMP_RHYTHMS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(OLD_COMP as Record<string, string>).filter(([k]) => k !== 'off')),
  ...Object.fromEntries(Object.entries(COMPS).map(([k, v]) => [k, v[0]])),
  ...MADE_COMP,
};
/** Rhythms with gaps where a chord that starts in between still has to be heard. */
export const SPARSE = new Set(['sustain', 'anticipate', 'charleston', 'jazz', 'soul', 'ballad', 'stabs', 'power', 'lazy', 'swells', 'made', 'tresillo']);

/** muted: strings stopped by the hand, a scratch. palm: the hand rests on the bridge, so notes thump and stop. low: only a bass string, the root (1) or the one after it (2). */
/** A player holding back: only what carries the rhythm. */
export function thinned<T extends CompHit>(hits: T[], m: Meter): T[] {
  const beats = new Set<number>(groupStarts(m));
  let kept = hits.filter((h) => h.arp != null || h.low || (!h.muted && (h.vel >= 74 || beats.has(h.at))));
  if (!kept.length && hits.length) kept = [hits.reduce((a, b) => (b.vel > a.vel ? b : a))];
  // What is left out was the same chord going on, so let the one before it ring.
  return kept.map((h) => {
    let end = h.at + h.dur;
    for (const x of hits) if (x.at > h.at && !kept.includes(x) && !x.muted && x.at - end < 40) end = x.at + x.dur;
    return end > h.at + h.dur ? { ...h, dur: end - h.at } : h;
  });
}
/** Rhythms that leave room, and that a second player could fill. */
export const RHYTHMIC = new Set([...Object.keys(COMPS), 'made'].filter((x) => !['floating', 'ballad', 'power', 'swells', 'lazy', 'gallop', 'chug', 'boomchuck'].includes(x)));

const PALM = new Set(['chug', 'gallop']);
export interface CompHit { at: number; dur: number; vel: number; arp: number | null; muted?: boolean; low?: 1 | 2; palm?: boolean }
export function compLine(m: Meter, rhythm: string, bar: number, seed = 0): CompHit[] {
  const steps = stepsOf(m);
  if (rhythm === 'arpMade') { // eight steps of sixteenths or eighths, over and over
    const by = chance(seed, 87) > 0.65 ? 1 : 2;
    return steps.filter((_, i) => i % by === 0)
      .map((s, i) => ({ at: s.at, dur: by * STEP * 1.6, vel: Math.round((i % 4 ? 62 : 78) * (0.94 + 0.12 * chance(bar * 16 + i, 14))), arp: Math.floor(chance(seed * 16 + (i % 8), 88) * 5) }))
      .filter((_, i) => i === 0 || chance(seed * 16 + (i % 8), 89) > 0.14);
  }
  const kind = COMPS[rhythm];
  if (!kind && rhythm !== 'made') return compBar(m, rhythm, bar);
  // Without a seed every bar is picked afresh. With one, four bars make a phrase that comes back.
  const list = kind?.[1] ?? [];
  const p = !kind ? madeRhythm(seed + 1, bar) : list[Math.floor((seed ? chance(seed * 4 + [0, 1, 0, 2][bar & 3], 12) : chance(bar, 13)) * list.length)];
  const out: CompHit[] = [];
  steps.forEach((s, i) => {
    const c = read(p, 0, s);
    const d = s.extra ? 0 : c === 'x' ? 5 : c === 'B' ? 8 : c === 'b' ? 7 : +c;
    if (!d) return;
    let j = i + 1;
    while (j < steps.length && (steps[j].extra || read(p, 0, steps[j]) === '.')) j++;
    out.push({ at: s.at, dur: Math.max(50, ((steps[j]?.at ?? barLen(m)) - s.at) * 0.94), vel: Math.round((22 + d * 9.5) * (0.94 + 0.12 * chance(bar * 16 + i, 14))), arp: null, ...(c === 'x' && { muted: true }), ...(c === '6' && PALM.has(rhythm) && { palm: true }), ...(c === 'B' && { low: 1 as const }), ...(c === 'b' && { low: 2 as const }) });
  });
  return out;
}
