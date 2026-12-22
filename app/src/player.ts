// Plays a compiled song on the Web Audio clock. Positions are seconds at speed 1.
import { audioCtx, soon, output, sound, steadyTimer, loadInstrument, isLoaded, Channel, hasBass } from './audio';
import { barHits, playTick, type Layer } from './metro';
import type { Compiled, PlayNote } from './compile';

/** Bars played, then bars of silence, over and over. */
export interface Gaps { play: number; rest: number; keepDrums: boolean }
/** Speed added each time the loop comes round, up to a limit. */
export interface Ramp { by: number; to: number }

/** Seconds scheduled ahead: enough for a slow moment on top of what the device keeps ready. */
const ahead = () => 0.14 + 2 * (audioCtx().baseLatency || 0);

interface Click { sec: number; accent: number; layer: number }

export class Player {
  private c: Compiled | null = null;
  private clicks: Click[] = [];
  private barSecs: { sec: number }[] = [];
  private layers: Layer[] = [];
  private gains = new Map<string, Channel>(); // one per track: volume, mute, solo
  private session = new Map<string, GainNode>(); // one per run, so a seek can cut ringing notes
  private anchors: { time: number; sec: number; speed: number }[] = []; // clock time ↔ song position, newest last
  private stopTimer: (() => void) | null = null;
  private cursor = 0; // song seconds scheduled so far
  private rest = 0; // position while stopped
  private bpm = 100; // what echoes are timed to
  speed = 1;
  click = false;
  loop: { a: number; b: number } | null = null;
  gaps: Gaps | null = null;
  ramp: Ramp | null = null;
  onEnd: () => void = () => {};
  onSpeed: (v: number) => void = () => {};

  get playing() { return !!this.stopTimer; }

  /** Swap in an edited song. Works while playing. */
  setSong(c: Compiled, layers: Layer[]) {
    // Keep the playhead on the same beat when an edit changes the tempo.
    const old = this.c;
    const moved = old && old.song.id === c.song.id && old.song.tempos !== c.song.tempos && JSON.stringify(old.song.tempos) !== JSON.stringify(c.song.tempos);
    const at = moved ? old.secToTick(this.position()) : 0;
    this.c = c;
    this.layers = layers;
    this.barSecs = c.bars.map((b) => ({ sec: c.tickToSec(b.tick) }));
    this.clicks = c.bars.flatMap((b) => barHits(b.meter, b.pulse, layers).map((h) => ({ sec: c.tickToSec(b.tick + h.frac * b.len), accent: h.accent, layer: h.layer })));
    if (this.playing) {
      this.applyMix();
      this.load();
    }
    if (moved) this.seek(c.tickToSec(at));
  }

  /** Swap the song while it plays, and let every part but the drums change right away instead of after what is already lined up. */
  setSongNow(c: Compiled, layers: Layer[]) {
    this.setSong(c, layers);
    if (!this.anchors.length) return;
    const now = audioCtx().currentTime;
    const { tracks } = c.song;
    const pitched = (n: PlayNote) => tracks[n.track].kind !== 'drums';
    for (const [id, g] of this.session) {
      if (!tracks.some((t) => t.id === id && t.kind !== 'drums')) continue;
      g.gain.setTargetAtTime(0, now, 0.02);
      setTimeout(() => g.disconnect(), 250);
      this.session.delete(id);
    }
    const at = Math.max(now + 0.01, this.anchors[0].time);
    let k = this.anchors.length - 1;
    while (k > 0 && this.anchors[k].time > at) k--;
    this.sustain(this.anchors[k].sec + (at - this.anchors[k].time) * this.anchors[k].speed, at, pitched);
    // The loop may come round between now and the last note that was lined up.
    for (; k < this.anchors.length; k++) {
      const a = this.anchors[k];
      const next = this.anchors[k + 1];
      const from = Math.max(a.sec, a.sec + (at - a.time) * a.speed);
      const to = next ? a.sec + (next.time - a.time) * a.speed : this.cursor;
      for (let i = lowerBound(c.notes, from); i < c.notes.length && c.notes[i].sec < to; i++) if (pitched(c.notes[i])) this.note(c.notes[i], a.time + (c.notes[i].sec - a.sec) / a.speed);
      if (next) this.sustain(next.sec, next.time, pitched);
    }
  }

  /** Get the recordings this song needs. Resolves when all of them are in memory. */
  load(): Promise<unknown> {
    return Promise.all(this.sounds().map(loadInstrument));
  }
  private sounds() { return [...new Set((this.c?.song.tracks ?? []).map((t) => (t.instrument)))]; }
  get loaded() { return this.sounds().every(isLoaded); }

  private tempoAt(sec: number) {
    const { song, secToTick } = this.c!;
    const t = secToTick(sec + 0.001);
    return ((song.tempos.length > 1 ? song.tempos.findLast((x) => x.at <= t) : null) ?? song.tempos[0]).bpm * this.speed;
  }
  private applyMix() {
    const { tracks } = this.c!.song;
    for (const [id, ch] of this.gains) if (!tracks.some((t) => t.id === id)) { // its track is gone
      this.gains.delete(id);
      this.session.delete(id);
      ch.close();
    }
    const solo = tracks.some((t) => t.solo);
    const band = hasBass(tracks);
    const heard = new Map<string, number>();
    for (const t of tracks) {
      const nth = heard.get(t.instrument) ?? 0;
      heard.set(t.instrument, nth + 1);
      let g = this.gains.get(t.id);
      if (!g) this.gains.set(t.id, (g = new Channel()));
      g.set(t.instrument, t.mute || (solo && !t.solo) ? 0 : t.volume, t.pan ?? nth % 2 === 1, t.fx, this.bpm, band);
    }
  }

  private dest(id: string): GainNode {
    let g = this.session.get(id);
    if (!g) {
      g = audioCtx().createGain();
      g.connect(this.gains.get(id)?.input ?? output());
      this.session.set(id, g);
    }
    return g;
  }

  private cut() {
    if (!this.session.size) return;
    const now = audioCtx().currentTime;
    for (const g of this.session.values()) {
      g.gain.setTargetAtTime(0, now, 0.012);
      setTimeout(() => g.disconnect(), 200);
    }
    this.session = new Map();
  }

  play(countIn = false) {
    const c = this.c;
    if (!c) return;
    this.load();
    let from = this.rest;
    if (from >= c.lengthSec - 0.02) from = 0;
    if (this.loop && (from < this.loop.a - 0.01 || from >= this.loop.b - 0.01)) from = this.loop.a;
    this.halt();
    this.bpm = this.tempoAt(from);
    this.applyMix();
    let start = soon(0.08);
    if (countIn) {
      const tick = c.secToTick(from + 0.001);
      const bar = c.bars.findLast((b) => b.tick <= tick) ?? c.bars[0];
      const dur = (c.tickToSec(bar.tick + bar.len) - c.tickToSec(bar.tick)) / this.speed;
      const main: Layer = { id: 'c', kind: 'main', n: 0, tone: 'click', volume: 0.9, on: true };
      for (const h of barHits(bar.meter, 0, [main])) playTick('click', h.accent, 0.9, start + h.frac * dur, this.dest('click'));
      start += dur;
    }
    this.begin(start, from);
    this.stopTimer = steadyTimer(25, () => this.pump());
    this.pump();
  }

  private begin(time: number, sec: number) {
    this.anchors = [{ time, sec, speed: this.speed }];
    this.cursor = sec;
    this.sustain(sec, time);
  }

  /** Start notes that are already sounding at this position. */
  private sustain(sec: number, time: number, which: (n: PlayNote) => boolean = () => true) {
    for (const n of this.c!.notes) {
      if (n.sec >= sec) break;
      if (n.endSec - sec > 0.12 && this.c!.song.tracks[n.track].kind !== 'drums' && which(n)) this.note(n, time, sec);
    }
  }

  /** The end of the playing stretch a position is in, or null when the band rests there. */
  private heard(sec: number, drums: boolean): number | null {
    const g = this.gaps;
    if (!g || (drums && g.keepDrums)) return Infinity;
    const { bars, tickToSec } = this.c!;
    const i = Math.max(0, lowerBound(this.barSecs, sec + 0.002) - 1);
    const first = this.loop ? Math.max(0, lowerBound(this.barSecs, this.loop.a + 0.002) - 1) : 0;
    const k = (((i - first) % (g.play + g.rest)) + g.play + g.rest) % (g.play + g.rest);
    if (k >= g.play) return null;
    const last = bars[Math.min(bars.length - 1, i + g.play - 1 - k)];
    return tickToSec(last.tick + last.len);
  }

  private note(n: PlayNote, time: number, from = n.sec) {
    const t = this.c!.song.tracks[n.track];
    const until = this.heard(from, t.kind === 'drums');
    if (until == null) return;
    const len = Math.min(n.endSec, until) - from;
    sound(t.instrument, n.pitch, time, len / this.speed, n.vel, this.dest(t.id), n.slur && from === n.sec, n.palm);
  }

  private pump() {
    const c = this.c;
    if (!c || !this.anchors.length) return;
    const now = audioCtx().currentTime;
    const bpm = this.tempoAt(this.cursor);
    if (Math.abs(bpm - this.bpm) > this.bpm * 0.01) { this.bpm = bpm; this.applyMix(); }
    for (;;) {
      const anchor = this.anchors[this.anchors.length - 1];
      const horizon = anchor.sec + (now + ahead() - anchor.time) * anchor.speed;
      const looping = !!this.loop && this.cursor < this.loop.b;
      const end = looping ? this.loop!.b : c.lengthSec;
      const to = Math.min(horizon, end);
      if (to > this.cursor) {
        const at = (sec: number) => Math.max(now, anchor.time + (sec - anchor.sec) / anchor.speed);
        for (let i = lowerBound(c.notes, this.cursor); i < c.notes.length && c.notes[i].sec < to; i++) this.note(c.notes[i], at(c.notes[i].sec));
        if (this.click)
          for (let i = lowerBound(this.clicks, this.cursor); i < this.clicks.length && this.clicks[i].sec < to; i++) {
            const k = this.clicks[i];
            const l = this.layers[k.layer];
            playTick(l.tone, k.accent, l.volume, at(k.sec), this.dest('click'));
          }
        this.cursor = to;
      }
      if (horizon < end) return;
      const wrap = anchor.time + (end - anchor.sec) / anchor.speed;
      if (!looping) {
        if (now < wrap) return;
        this.rest = 0;
        this.halt();
        this.onEnd();
        return;
      }
      if (this.ramp && this.speed < this.ramp.to) {
        this.speed = Math.min(this.ramp.to, Math.round((this.speed + this.ramp.by) * 100) / 100);
        this.onSpeed(this.speed);
      }
      this.anchors.push({ time: wrap, sec: this.loop!.a, speed: this.speed });
      if (this.anchors.length > 4) this.anchors.shift();
      this.cursor = this.loop!.a;
      this.sustain(this.loop!.a, wrap);
      if (this.loop!.b - this.loop!.a < 0.05) return; // too short to loop within one pass
    }
  }

  private halt() {
    this.stopTimer?.();
    this.stopTimer = null;
    this.cut();
    this.anchors = [];
  }

  pause() {
    this.rest = this.position();
    this.halt();
  }

  /** Current position. During a count-in this is the start position. */
  position(): number {
    if (!this.anchors.length) return this.rest;
    const ctx = audioCtx();
    const now = ctx.currentTime - (ctx.outputLatency || 0);
    let a = this.anchors[0];
    for (const x of this.anchors) if (x.time <= now) a = x;
    return Math.max(a.sec, a.sec + (now - a.time) * a.speed);
  }

  seek(sec: number) {
    const s = Math.max(0, Math.min(sec, (this.c?.lengthSec ?? 0.001) - 0.001));
    this.rest = s;
    if (!this.playing) return;
    this.cut();
    this.begin(soon(0.03), s);
    this.pump();
  }

  setSpeed(v: number) {
    const s = this.position();
    this.speed = v;
    if (this.playing) this.seek(s);
  }
}

function lowerBound(list: { sec: number }[], sec: number) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].sec < sec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
