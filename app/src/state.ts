// App state. One open song, shared by every view. Change it only through edit().
import { signal, computed, effect, batch } from '@preact/signals';
import { compile, chordAt, nextChord, barAt, type Compiled } from './compile';
import { newSong, newId, type Song, type Pattern, type Track, type Clip } from './model';
import { Player, type Gaps, type Ramp } from './player';
import { saveSong } from './storage';
import { audioCtx, useBuffering, type Buffering } from './audio';
import { isNative } from './native';
import type { Layer } from './metro';

export type View = 'arrange' | 'edit' | 'play';
export type Step = 'beat' | 'bar' | 'section' | '2s' | '5s' | '10s';
export const STEPS: Record<Step, string> = { beat: 'Beat', bar: 'Bar', section: 'Section', '2s': '2 sec', '5s': '5 sec', '10s': '10 sec' };

// --- preferences (small, kept in localStorage) -------------------------------------------

export function pref<T>(key: string, initial: T) {
  let v = initial;
  try {
    const raw = localStorage.getItem(`musicjar.${key}`);
    if (raw != null) v = JSON.parse(raw);
  } catch { /* unreadable: use the default */ }
  const s = signal<T>(v);
  s.subscribe((x) => {
    try { localStorage.setItem(`musicjar.${key}`, JSON.stringify(x)); } catch { /* storage is off */ }
  });
  return s;
}

export const step = pref<Step>('step', 'bar');
export const countIn = pref('countIn', false);
export const clickOn = pref('click', false);
export const theme = pref<'dark' | 'light'>('theme', 'dark');
export const layers = pref<Layer[]>('layers', [{ id: 'main', kind: 'main', n: 0, tone: 'click', volume: 0.8, on: true }]);

// --- the open song ---------------------------------------------------------------------------

export const song = signal<Song>(newSong());
export const compiled = computed<Compiled>(() => compile(song.value));
export const selectedClip = signal<string | null>(null);
export const selectedTrack = signal<string | null>(null);
export const selectedNote = signal<number | null>(null);
export const toolPanel = signal<string | null>(null);
export const toast = signal<string | null>(null);

let toastTimer = 0;
export function say(text: string) {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = null), 3500);
}

const undoStack: Song[] = [];
const redoStack: Song[] = [];
export const canUndo = signal(false);
export const canRedo = signal(false);
let lastKey = '';
let saveTimer = 0;
let dirty = false;

function commit(next: Song) {
  dirty = true;
  batch(() => {
    song.value = next;
    canUndo.value = undoStack.length > 0;
    canRedo.value = redoStack.length > 0;
  });
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flush, 500);
}
export async function flush() {
  clearTimeout(saveTimer);
  if (!dirty || song.value.library) return;
  dirty = false;
  await saveSong(song.value).catch(() => say('Could not save: this browser refused storage.'));
}

/**
 * Change the open song. `fn` gets a copy to mutate. Edits with the same `key` in a row
 * (a drag, a slider) count as one undo step.
 */
export function edit(fn: (s: Song) => void, key = '') {
  const prev = song.value;
  const next = structuredClone(prev);
  fn(next);
  next.updated = Date.now();
  const fork = !!prev.library; // library songs stay intact: the first edit makes it yours
  if (fork) {
    next.library = undefined;
    next.id = newId();
  }
  if (!key || key !== lastKey) {
    undoStack.push(prev);
    if (undoStack.length > 80) undoStack.shift();
  }
  lastKey = key;
  redoStack.length = 0;
  commit(next);
  if (fork) {
    say('This is now your own copy.');
    window.dispatchEvent(new CustomEvent('song-forked'));
  }
}
/** Change something that isn't an edit (view settings, listening mutes): no undo step, and library songs stay library songs. */
export function tweak(patch: Partial<Song>) {
  dirty = true;
  song.value = { ...song.value, ...patch };
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flush, 500);
}
export const endGesture = () => { lastKey = ''; };

function travel(from: Song[], to: Song[]) {
  const s = from.pop();
  if (!s) return;
  to.push(song.value);
  lastKey = '';
  commit({ ...s, id: song.value.id, library: song.value.library });
}
export const undo = () => travel(undoStack, redoStack);
export const redo = () => travel(redoStack, undoStack);

export function openSong(s: Song) {
  if (song.value.id === s.id && song.value.tracks.length) return;
  flush();
  player.pause();
  undoStack.length = redoStack.length = 0;
  lastKey = '';
  dirty = false;
  batch(() => {
    canUndo.value = canRedo.value = false;
    loop.value = null;
    playing.value = waiting.value = false;
    ramp.value = gaps.value = null;
    song.value = s;
    selectedNote.value = null;
    selectedTrack.value = s.tracks[0]?.id ?? null;
    selectedClip.value = null;
  });
  seekTick(0);
}

export function findClip(s: Song, id: string | null): { track: Track; clip: Clip } | null {
  for (const t of s.tracks) for (const c of t.clips) if (c.id === id) return { track: t, clip: c };
  return null;
}
export const currentClip = computed(() => {
  const f = findClip(song.value, selectedClip.value);
  return f && { ...f, pattern: song.value.patterns[f.clip.pattern] as Pattern };
});
export function selectClip(id: string | null) {
  batch(() => {
    if (selectedClip.value !== id) selectedNote.value = null;
    selectedClip.value = id;
    const f = findClip(song.value, id);
    if (f) selectedTrack.value = f.track.id;
  });
}

// --- transport ----------------------------------------------------------------------------------

export const player = new Player();
export const playing = signal(false);
export const speed = signal(1);
export const loop = signal<{ a: number; b: number } | null>(null); // ticks
export const tick = signal(0); // playhead
export const waiting = signal(false); // sounds are still loading
export const ramp = signal<Ramp | null>(null);
export const gaps = signal<Gaps | null>(null);

player.onEnd = () => { playing.value = false; tick.value = 0; };
let atOnce = false;
effect(() => { const c = compiled.value; const l = layers.value; if (atOnce) player.setSongNow(c, l); else player.setSong(c, l); });
/** Swap the song under the playhead, heard right away. For live chords, which can't wait for what is lined up. */
export function swapNow(s: Song) {
  atOnce = true;
  try { song.value = s; } finally { atOnce = false; }
}
effect(() => { player.click = clickOn.value; });
player.onSpeed = (v) => { speed.value = v; };
effect(() => { player.ramp = ramp.value; });
effect(() => { player.gaps = gaps.value; });
// Fetch a song's sounds as soon as it's open, and new ones when a track changes instrument.
effect(() => { if (song.value.tracks.length) player.load(); });
effect(() => {
  const l = loop.value;
  const c = compiled.value;
  player.loop = l && l.a < c.length ? { a: c.tickToSec(l.a), b: c.tickToSec(Math.min(l.b, c.length)) } : null;
});

/** Counts the times the playhead moved by something other than playing on: a seek, or a loop coming round. */
export const jumps = signal(0);
const sync = () => {
  if (!playing.value || !player.playing) return;
  const now = compiled.value.secToTick(player.position());
  if (now < tick.value - 60) jumps.value++;
  tick.value = now;
};
const frame = () => { sync(); requestAnimationFrame(frame); };
requestAnimationFrame(frame);
setInterval(sync, 100); // keeps the playhead moving when the page isn't painting

export async function togglePlay() {
  if (playing.value) {
    const started = player.playing;
    player.pause();
    if (started) tick.value = compiled.value.secToTick(player.position());
    playing.value = waiting.value = false;
  } else {
    window.dispatchEvent(new CustomEvent('song-plays')); // the standalone metronome stops
    playing.value = true;
    audioCtx(); // wake the audio while we're still inside the tap
    if (!player.loaded) {
      const id = song.value.id;
      waiting.value = true;
      await Promise.race([player.load(), new Promise((r) => setTimeout(r, 8000))]);
      if (!waiting.value || song.value.id !== id) return; // stopped or moved on meanwhile
      waiting.value = false;
    }
    if (!player.playing) player.play(countIn.value);
  }
}
export function seekTick(t: number) {
  const c = compiled.value;
  const x = Math.max(0, Math.min(t, c.length - 1));
  player.seek(c.tickToSec(x));
  tick.value = x;
  jumps.value++;
}
export function setSpeed(v: number) {
  speed.value = Math.round(Math.min(2, Math.max(0.2, v)) * 100) / 100;
  player.setSpeed(speed.value);
}

/** Where a skip lands. Going back first returns to the start of the current unit. */
export function skipTarget(c: Compiled, from: number, unit: Step, dir: 1 | -1): number {
  if (/s$/.test(unit)) return c.secToTick(Math.max(0, Math.min(c.lengthSec, c.tickToSec(from) + dir * parseInt(unit))));
  const bar = barAt(c.bars, from);
  let points: number[];
  if (unit === 'section' && c.sections.length) points = [0, ...c.sections.map((s) => s.tick)];
  else if (unit === 'beat') {
    const u = (480 * 4) / bar.meter.den;
    const prev = c.bars[bar.index - 1];
    points = Array.from({ length: bar.meter.num + 1 }, (_, i) => bar.tick + i * u);
    if (prev) points.unshift(prev.tick + prev.len - (480 * 4) / prev.meter.den);
  } else {
    const every = unit === 'section' ? 8 : 1; // no sections marked: jump eight bars
    points = c.bars.filter((b) => b.index % every === 0).map((b) => b.tick);
  }
  if (dir > 0) return points.find((p) => p > from + 1) ?? from;
  // A press just after a line means "the one before".
  const grace = unit === 'beat' ? 90 : 200;
  return points.filter((p) => p < from - grace).pop() ?? 0;
}
export const skip = (dir: 1 | -1, unit: Step = step.value) => seekTick(skipTarget(compiled.value, tick.value, unit, dir));

export function setLoopEdge(edge: 'a' | 'b') {
  const b = barAt(compiled.value.bars, tick.value);
  const l = loop.value ?? { a: b.tick, b: b.tick + b.len };
  loop.value = edge === 'a' ? { a: b.tick, b: Math.max(l.b, b.tick + b.len) } : { a: Math.min(l.a, b.tick), b: b.tick + b.len };
}
/** Loop the current section, or four bars when no sections are marked. */
export function toggleLoop() {
  if (loop.value) return void (loop.value = null);
  const { sections, bars } = compiled.value;
  const s = sections.find((x) => tick.value >= x.tick && tick.value < x.end);
  const b = barAt(bars, tick.value);
  const last = bars[Math.min(bars.length - 1, b.index + 3)];
  loop.value = s ? { a: s.tick, b: s.end } : { a: b.tick, b: last.tick + last.len };
}

/** The chord and bar under the playhead. These only notify when they change. */
/** Phones keep more sound ready unless you say otherwise. Counts from the next start of the app. */
export const buffering = pref<Buffering>('buffering', isNative || /Android|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? '') ? 'steady' : 'quick');
useBuffering(buffering.value);

export const nowChord = computed(() => chordAt(compiled.value, tick.value));
export const nowBar = computed(() => barAt(compiled.value.bars, tick.value));
/** The chord that comes after this one, and the tick it's due. In a loop that can be past the loop's end, on its next round. */
export const comingUp = computed(() => {
  const now = nowChord.value;
  const l = loop.value;
  const at = now ? Math.min(now.end, l && nowBar.value.tick >= l.a && nowBar.value.tick < l.b ? l.b : Infinity) - 1 : nowBar.value.tick;
  const chord = nextChord(compiled.value, at, l);
  return chord && { chord, due: at + chord.in };
});
