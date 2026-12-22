// Play: falling notes, tablature and sheet music, stacked in any combination on one playhead.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { effect } from '@preact/signals';
import { buildScoreParts } from './score';
import { GuideLane } from './guide';
import { Parts } from './parts';
import { Field, Icon, IconButton, Seg, Select, Sheet } from '../ui/bits';
import { ink, box, FONT, isBlack } from '../ui/surface';
import { song, compiled, tick, playing, nowChord, nowBar, comingUp, seekTick, skip, step, STEPS, pref, tweak, togglePlay, theme, loop } from '../state';
import { clipTo, isLooping, passes } from '../passes';
import { barAt, tabFor, GUITAR, BASS, type Compiled } from '../compile';
import { isBass } from '../audio';
import { TRACK_COLORS } from '../model';
import { pretty, pitchClass, SCALES } from '@engine/lib/theory.js';

const LANES: [id: string, name: string, short: string][] = [['fall', 'Falling notes', 'Notes'], ['tab', 'Tab', 'Tab'], ['sheet', 'Sheet music', 'Sheet'], ['guide', 'Lead guide', 'Guide']];
const ZOOM = [0.4, 2.5];
const colorBy = pref<'track' | 'degree'>('colorBy', 'track');
const zoom = pref('fallZoom', 1);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const setView = (patch: NonNullable<typeof song.value.view>) => tweak({ view: { ...song.value.view, ...patch } });

export function Play() {
  const s = song.value;
  const lanes = s.view?.lanes?.length ? s.view.lanes : ['fall'];
  const pitched = s.tracks.filter((t) => t.kind === 'pitched');
  const focus = pitched.find((t) => t.id === s.view?.focus) ?? pitched[0];
  const [sheet, setSheet] = useState<'parts' | 'display' | null>(null);
  const off = s.tracks.filter((t) => t.mute).length;
  const toggle = (id: string) => {
    const next = LANES.map((l) => l[0]).filter((l) => (l === id ? !lanes.includes(l) : lanes.includes(l)));
    if (next.length) setView({ lanes: next });
  };
  return (
    <div class="view">
      <Hud />
      <div class="play-bar">
        <div class="views" role="group" aria-label="What you see">
          {LANES.map(([id, name, short]) => <button type="button" key={id} class={lanes.includes(id) ? 'on' : ''} aria-pressed={lanes.includes(id)} aria-label={name} title={name} onClick={() => toggle(id)}>{short}</button>)}
        </div>
        <button type="button" class="btn small parts-btn" onClick={() => setSheet('parts')} aria-label="Parts: volume and mute"><Icon name="mixer" size={18} /><span>Parts</span><b class={`num ${off ? 'some' : ''}`}>{s.tracks.length - off}/{s.tracks.length}</b></button>
        <IconButton icon="eye" label="Display options" onClick={() => setSheet('display')} />
      </div>
      <div class="lanes">
        {!s.tracks.length && <p class="empty" style={{ margin: '24px' }}>This song is empty. Add a track in Arrange, and it will show up here.</p>}
        {lanes.includes('guide') && <GuideLane />}
        {focus && lanes.includes('sheet') && <SheetLane c={compiled.value} track={s.tracks.indexOf(focus)} />}
        {focus && lanes.includes('tab') && <TabLane c={compiled.value} track={s.tracks.indexOf(focus)} />}
        {s.tracks.length > 0 && lanes.includes('fall') && <FallLane />}
      </div>
      {sheet === 'parts' && <Parts onClose={() => setSheet(null)} />}
      {sheet === 'display' && (
        <Sheet title="Display" onClose={() => setSheet(null)}>
          <Field label="Size of falling notes" hint="On a touch screen you can also pinch them.">
            <input type="range" min={ZOOM[0]} max={ZOOM[1]} step={0.1} aria-label="Falling notes zoom" value={zoom.value} onInput={(e) => (zoom.value = +e.currentTarget.value)} />
          </Field>
          <Field label="Colors"><Seg label="Colors" value={colorBy.value} options={[['track', 'By part'], ['degree', 'By scale step']]} onChange={(v) => (colorBy.value = v)} /></Field>
          {focus && <Field label="Tab and sheet music show"><Select label="Track shown as notation" value={focus.id} options={pitched.map((t) => [t.id, t.name])} onChange={(v) => setView({ focus: v })} /></Field>}
        </Sheet>
      )}
    </div>
  );
}

function Hud() {
  const now = nowChord.value;
  const next = comingUp.value?.chord;
  return (
    <div class="hud">
      <div class={`hud-now ${(now?.sym.length ?? 0) > 6 ? 'long' : ''}`} aria-live="off">{now ? pretty(now.sym) : '–'}</div>
      <div class="hud-scale">
        {now?.scale && <><b>{now.scale.name}</b><span>{now.exact ? now.scale.why : 'Chord detected from the notes'}</span></>}
      </div>
      <div class="hud-next">{next && <>Next <b>{pretty(next.sym)}</b></>}</div>
    </div>
  );
}

// --- shared lane behavior ------------------------------------------------------------------------

/** Drag by some ticks. Inside a loop you go round it, like the picture does. */
function scrubTo(from: number, by: number) {
  const l = loop.value;
  if (!isLooping(from, l)) return seekTick(from + by);
  const len = l.b - l.a;
  seekTick(l.a + ((((from + by - l.a) % len) + len) % len));
}
/** Where a loop comes round. */
function seam(g: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = color; g.globalAlpha = 0.8; g.fillRect(x, y, w, h); g.globalAlpha = 1;
}

/** Canvas that repaints with the playhead. Drag to scrub, double-tap a side to skip. */
function useLane(paint: (g: CanvasRenderingContext2D, w: number, h: number) => void, scrub: (dx: number, dy: number) => number, deps: unknown[], pinch?: (by: number) => void) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [flash, setFlash] = useState<{ side: 'l' | 'r'; n: number } | null>(null);
  const fn = useRef(paint);
  fn.current = paint;
  const scr = useRef(scrub);
  scr.current = scrub;
  const pin = useRef(pinch);
  pin.current = pinch;
  useEffect(() => {
    const el = cv.current!;
    const draw = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(2.5, devicePixelRatio || 1);
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      const g = el.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      fn.current(g, w, h);
    };
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    const stop = effect(() => { tick.value; theme.value; zoom.value; colorBy.value; loop.value; draw(); });
    return () => { ro.disconnect(); stop(); };
  }, deps);

  useEffect(() => {
    const el = cv.current!;
    let from: { x: number; y: number; tick: number; moved: boolean; resume: boolean } | null = null;
    let last = { t: 0, x: 0 };
    const fingers = new Map<number, [number, number]>();
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    let apart = 0; // how far apart two fingers were; 0 when not pinching
    const lift = (e: PointerEvent) => { fingers.delete(e.pointerId); if (!fingers.size) apart = 0; };
    const down = (e: PointerEvent) => {
      if (e.button) return;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2 && pin.current) {
        if (from?.resume) togglePlay();
        from = null;
        apart = spread();
        return;
      }
      if (fingers.size > 1) return;
      from = { x: e.clientX, y: e.clientY, tick: tick.value, moved: false, resume: false };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (apart && fingers.size === 2) {
        const to = spread();
        pin.current?.(to / apart);
        apart = to;
        return;
      }
      if (!from) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (!from.moved && Math.hypot(dx, dy) > 6) {
        from.moved = true;
        from.tick = tick.value;
        if (playing.value) { from.resume = true; togglePlay(); }
      }
      if (from.moved) scrubTo(from.tick, scr.current(dx, dy));
    };
    const up = (e: PointerEvent) => {
      lift(e);
      const f = from;
      from = null;
      if (!f) return;
      if (f.moved) { if (f.resume) togglePlay(); return; }
      const now = performance.now();
      const r = el.getBoundingClientRect();
      const side = e.clientX - r.left < r.width / 2 ? 'l' : 'r';
      if (now - last.t < 400 && Math.abs(e.clientX - last.x) < 60) {
        skip(side === 'l' ? -1 : 1);
        setFlash({ side, n: now });
      }
      last = { t: now, x: e.clientX };
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); scrubTo(tick.value, scr.current(-e.deltaX * 0.6, e.deltaY * 0.6)); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', (e) => { lift(e); if (from?.resume) togglePlay(); from = null; });
    el.addEventListener('wheel', wheel, { passive: false });
  }, []);
  const overlay = flash && <div key={flash.n} class={`flash ${flash.side}`}>{flash.side === 'l' ? '← ' : ''}{STEPS[step.value]}{flash.side === 'r' ? ' →' : ''}</div>;
  return { cv, overlay };
}

// --- falling notes ----------------------------------------------------------------------------------

interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string }
const glows = new Map<string, HTMLCanvasElement>();
/** Soft round glow, pre-rendered per color because canvas shadows are slow on phones. */
function glow(color: string) {
  let c = glows.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, color);
  r.addColorStop(1, 'transparent');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  glows.set(color, c);
  return c;
}
const degreeColor = (semi: number, light: boolean) => `oklch(${light ? 0.6 : 0.8} 0.135 ${(semi * 30 + 65) % 360})`;
const lower = <T,>(list: T[], fn: (x: T) => boolean) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (fn(list[m])) hi = m; else lo = m + 1; } return lo; };

function FallLane() {
  const c = compiled.value;
  const data = useMemo(() => {
    const notes = c.byTrack.flatMap((l, i) => (c.song.tracks[i].kind === 'drums' ? [] : l)).sort((a, b) => a.t - b.t);
    let lo = 60, hi = 72, longest = 0;
    for (const n of notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); longest = Math.max(longest, n.dur); }
    while (hi - lo < 28) { lo--; hi++; }
    while (isBlack(lo)) lo--;
    while (isBlack(hi)) hi++;
    const whites: number[] = [];
    for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
    return { notes, lo, hi, whites, longest: longest + 240 };
  }, [c]);
  const fx = useRef({ sparks: [] as Spark[], lit: new Set<unknown>(), last: 0, at: 0 });
  const keyPcs = useMemo(() => c.bars.map((b) => pitchClass(b.key) as number), [c]);

  const ppt = (h: number) => ((h * 0.8) / 1920) * 0.62 * zoom.value;
  const { cv, overlay } = useLane((g, w, h) => {
    const k = ink();
    const light = theme.value === 'light';
    const now = tick.value;
    const kh = Math.min(110, Math.max(54, h * 0.2));
    const hit = h - kh;
    const s = ppt(h);
    const ww = w / data.whites.length;
    const bw = ww * 0.62;
    const pos = (m: number): [number, number] => {
      const i = lower(data.whites, (x) => x >= m);
      return isBlack(m) ? [i * ww - bw / 2, bw] : [i * ww, ww];
    };
    const y = (t: number) => hit - (t - now) * s;
    const top = now + hit / s;
    const colorOf = (n: { track: number; pitch: number; tick: number }) => (colorBy.value === 'degree' ? degreeColor((n.pitch - keyPcs[barAt(c.bars, n.tick).index] + 120) % 12, light) : TRACK_COLORS[c.song.tracks[n.track].color]);

    g.fillStyle = k.well;
    g.fillRect(0, 0, w, h);
    for (let m = data.lo; m <= data.hi; m++) {
      const [x, kw] = pos(m);
      if (isBlack(m)) { g.fillStyle = light ? 'rgba(19,33,31,.05)' : 'rgba(255,255,255,.022)'; g.fillRect(x, 0, kw, hit); }
      else if (m % 12 === 0 || m % 12 === 5) { g.fillStyle = k.line; g.globalAlpha = 0.55; g.fillRect(x, 0, 1, hit); g.globalAlpha = 1; }
    }
    const looping = isLooping(now, loop.value);
    const round = passes(now, now - 60, top, loop.value);
    if (loop.value && !looping) {
      const a = y(loop.value.a), b = y(loop.value.b);
      g.fillStyle = k.cool; g.globalAlpha = 0.07; g.fillRect(0, b, w, Math.min(hit, a) - b); g.globalAlpha = 1;
    }
    g.font = `500 12px ${FONT}`;
    g.textBaseline = 'alphabetic';
    for (const p of round) for (let i = lower(c.bars, (b) => b.tick >= p.from); i < c.bars.length && c.bars[i].tick < Math.min(p.to, top - p.shift); i++) {
      const by = y(c.bars[i].tick + p.shift);
      if (by > hit) continue;
      if (looping && c.bars[i].tick === p.from) seam(g, k.cool, 0, by - 1, w, 2);
      else { g.fillStyle = k.line; g.fillRect(0, by, w, 1); }
      g.fillStyle = k.dim;
      g.fillText(String(i + 1), 8, by - 5);
    }

    const active = new Map<number, string>();
    const lit = new Set<unknown>();
    for (const p of round) for (let i = lower(data.notes, (n) => n.t >= Math.max(p.from, now - p.shift) - data.longest); i < data.notes.length && data.notes[i].t < Math.min(p.to, top - p.shift); i++) {
      const n = data.notes[i];
      const part = clipTo(p, n.t, n.t + n.dur);
      if (!part) continue;
      const tr = c.song.tracks[n.track];
      const [start, end] = part;
      if (end < now) continue;
      const [x, kw] = pos(n.pitch);
      const col = colorOf(n);
      const on = start <= now && end > now + 6;
      const y0 = y(end);
      const y1 = Math.min(hit, y(start));
      g.globalAlpha = tr.mute ? 0.28 : on ? 1 : 0.66 + (n.vel / 127) * 0.24;
      g.fillStyle = col;
      box(g, x + 1, y0 + 1, kw - 2, y1 - y0 - 2, 5);
      g.fill();
      if (tr.mute) { g.globalAlpha = 0.9; g.strokeStyle = col; g.lineWidth = 1.5; g.stroke(); }
      if (isBlack(n.pitch) && !tr.mute) { g.globalAlpha = 0.22; g.fillStyle = '#000'; g.fill(); }
      if (on && !tr.mute) {
        active.set(n.pitch, col);
        lit.add(n);
        g.globalCompositeOperation = light ? 'source-over' : 'lighter';
        g.globalAlpha = light ? 0.35 : 0.55;
        const r = Math.max(kw * 2.4, 34);
        g.drawImage(glow(col), x + kw / 2 - r, hit - r * 0.9, r * 2, r * 1.6);
        g.globalCompositeOperation = 'source-over';
        if (!fx.current.lit.has(n) && playing.value && !calm())
          for (let p = 0; p < 7; p++) fx.current.sparks.push({ x: x + kw / 2 + (Math.random() - 0.5) * kw, y: hit, vx: (Math.random() - 0.5) * 70, vy: -60 - Math.random() * (60 + n.vel), life: 1, color: col });
      }
    }
    g.globalAlpha = 1;
    fx.current.lit = lit;

    const t = performance.now();
    const dt = Math.min(0.05, (t - fx.current.last) / 1000);
    fx.current.last = t;
    if (fx.current.sparks.length > 260) fx.current.sparks.splice(0, fx.current.sparks.length - 260);
    fx.current.sparks = fx.current.sparks.filter((p) => (p.life -= dt * 1.7) > 0);
    for (const p of fx.current.sparks) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 120 * dt;
      g.globalAlpha = p.life;
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x, p.y, 1 + p.life * 1.6, 0, 7); g.fill();
    }
    g.globalAlpha = 1;

    // Keyboard, with the current scale marked by dots.
    const scale = nowChord.value?.scale;
    const pcs = scale ? scalePcs(scale) : null;
    const key = (m: number) => {
      const [x, kw] = pos(m);
      const b = isBlack(m);
      const col = active.get(m);
      const len = b ? kh * 0.62 : kh;
      g.fillStyle = col ?? (b ? '#1b2628' : '#f3f1ea');
      box(g, x + (b ? 0 : 0.5), hit, kw - (b ? 0 : 1), len - 2, 4);
      g.fill();
      if (pcs?.has(m % 12) && kw > 7) {
        g.fillStyle = m % 12 === pitchClass(scale.root) ? '#e08a1e' : b ? '#7fa8a3' : '#7d9a96';
        g.beginPath(); g.arc(x + kw / 2, hit + len - 11, Math.min(3.4, kw / 5), 0, 7); g.fill();
      }
      if (!b && m % 12 === 0 && kw > 13) {
        g.fillStyle = '#66706e'; g.font = `500 10px ${FONT}`; g.textAlign = 'center';
        g.fillText(`C${m / 12 - 1}`, x + kw / 2, hit + len - 18); g.textAlign = 'left';
      }
    };
    g.fillStyle = '#0a0f10';
    g.fillRect(0, hit, w, kh);
    for (const m of data.whites) key(m);
    for (let m = data.lo; m <= data.hi; m++) if (isBlack(m)) key(m);
    g.fillStyle = k.accent;
    g.fillRect(0, hit - 1.5, w, 2);
  }, (_dx, dy) => dy / ppt(cv.current?.clientHeight ?? 500), [c, data], (by) => { zoom.value = Math.min(ZOOM[1], Math.max(ZOOM[0], zoom.value * by)); });
  return <div class="lane fall"><canvas ref={cv} role="img" aria-label="Falling notes above a piano keyboard" />{overlay}</div>;
}

const pcCache = new Map<string, Set<number>>();
export function scalePcs(s: { root: string; scale: string }): Set<number> {
  const id = `${s.root}:${s.scale}`;
  if (!pcCache.has(id)) pcCache.set(id, new Set(SCALES[s.scale].intervals.map((i: number) => (pitchClass(s.root) + i) % 12)));
  return pcCache.get(id)!;
}

// --- tab -----------------------------------------------------------------------------------------------

function TabLane({ c, track }: { c: Compiled; track: number }) {
  const tuning = isBass(c.song.tracks[track].instrument) ? BASS : GUITAR;
  const notes = c.byTrack[track];
  const tab = useMemo(() => tabFor(notes, tuning), [notes, tuning]);
  const longest = useMemo(() => notes.reduce((m, q) => Math.max(m, q.dur), 0) + 240, [notes]);
  const ppt = 0.13;
  const { cv, overlay } = useLane((g, w, h) => {
    const k = ink();
    const now = tick.value;
    const n = tuning.midi.length;
    const left = Math.min(150, w * 0.26);
    const gap = Math.min(23, (h - 48) / (n - 1 + 0.6));
    const y0 = (h - gap * (n - 1)) / 2 + 12;
    const sy = (s: number) => y0 + (n - 1 - s) * gap;
    const x = (t: number) => left + (t - now) * ppt;
    const from = now - left / ppt;
    const to = now + (w - left) / ppt;
    g.fillStyle = k.well;
    g.fillRect(0, 0, w, h);
    g.fillStyle = k.dim;
    g.globalAlpha = 0.45;
    for (let s = 0; s < n; s++) g.fillRect(0, sy(s), w, 1);
    g.globalAlpha = 1;
    g.textBaseline = 'middle';
    const looping = isLooping(now, loop.value);
    const round = passes(now, from, to, loop.value);
    for (const p of round) for (let i = lower(c.bars, (b) => b.tick >= Math.max(p.from, from - p.shift)); i < c.bars.length && c.bars[i].tick < Math.min(p.to, to - p.shift); i++) {
      const bx = x(c.bars[i].tick + p.shift);
      if (looping && c.bars[i].tick === p.from) seam(g, k.cool, bx - 1, y0 - 4, 3, gap * (n - 1) + 8);
      else { g.fillStyle = k.dim; g.fillRect(bx, y0, 1.5, gap * (n - 1)); }
      g.fillStyle = k.dim;
      g.font = `500 11px ${FONT}`;
      g.fillText(String(i + 1), bx + 4, y0 - 9);
    }
    g.fillStyle = k.accent;
    g.fillRect(left - 1, y0 - 18, 2, gap * (n - 1) + 28);
    g.textAlign = 'left';
    for (const p of round) for (const ch of c.chords) {
      const part = clipTo(p, ch.tick, ch.end);
      if (!part || part[1] < from || part[0] > to) continue;
      const on = part[0] <= now && part[1] > now;
      g.font = `650 15px ${FONT}`;
      g.fillStyle = on ? k.accent : k.text;
      g.fillText(pretty(ch.sym), Math.max(x(part[0]) + 2, on ? 26 : -200), 14);
    }
    g.textAlign = 'center';
    const color = TRACK_COLORS[c.song.tracks[track].color];
    for (const p of round) for (let i = lower(notes, (q) => q.tick >= Math.max(p.from, from - p.shift) - longest); i < notes.length && notes[i].tick < Math.min(p.to, to - p.shift); i++) {
      const f = tab[i];
      const q = notes[i];
      const part = f && clipTo(p, q.t, q.t + q.dur);
      if (!f || !part || part[1] < from) continue;
      const [start, end] = part;
      const on = start <= now && end > now;
      const nx = x(start);
      const ny = sy(f.s);
      const label = String(f.f);
      g.font = `650 13px ${FONT}`;
      const tw = g.measureText(label).width + 9;
      if (end - start > 200) { g.fillStyle = color; g.globalAlpha = on ? 0.55 : 0.22; g.fillRect(nx, ny - 2, Math.max(0, (end - start) * ppt - 8), 4); g.globalAlpha = 1; }
      g.fillStyle = on ? color : k.raise;
      box(g, nx - tw / 2, ny - 9, tw, 18, 6);
      g.fill();
      g.fillStyle = on ? '#141414' : k.text;
      g.fillText(label, nx, ny + 1);
    }
    g.fillStyle = k.well;
    g.fillRect(0, y0 - 6, 20, gap * (n - 1) + 14);
    g.font = `600 11px ${FONT}`;
    g.fillStyle = k.dim;
    tuning.names.forEach((nm, s) => g.fillText(nm, 10, sy(s) + 1));
    g.textAlign = 'left';
  }, (dx) => -dx / ppt, [c, tab]);
  return <div class="lane tab"><canvas ref={cv} role="img" aria-label="Tablature" />{overlay}</div>;
}

// --- sheet music -------------------------------------------------------------------------------------------

function SheetLane({ c, track }: { c: Compiled; track: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [error, setError] = useState('');
  const handle = useRef<any>(null);
  const perLine = Math.max(1, Math.floor((size.w - 120) / 230));
  const [rowH, setRowH] = useState(160);
  const page = perLine * Math.max(1, Math.min(4, Math.floor((size.h + 24) / rowH)));
  // Turn the page when the playhead leaves it. A loop starts on a fresh page, so a short one never turns at all.
  const bar = nowBar.value;
  const start = isLooping(bar.tick, loop.value) ? barAt(c.bars, loop.value.a).index : 0;
  const first = start + Math.floor((bar.index - start) / page) * page;

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!size.w) return;
    let live = true;
    Promise.all([import('vexflow'), import('@engine/notation/render.js')]).then(([vf, r]) => {
      if (!live || !host.current) return;
      try {
        const score = buildScoreParts(c, track, first, page);
        setRowH(score.staves.length > 1 ? 250 : 160);
        handle.current = r.renderScore((vf as any).Flow ?? (vf as any).default.Flow, host.current, score, { width: size.w - 12 });
        handle.current.highlight(tick.value);
        setError('');
      } catch (err) {
        console.error(err);
        setError('These bars could not be drawn as sheet music.');
      }
    }, () => live && setError('Could not load the notation library.'));
    return () => { live = false; };
  }, [c, track, first, page, size.w]);
  useEffect(() => effect(() => { const t = tick.value; handle.current?.highlight(t); }), []);
  return (
    <div class="lane sheet-lane" ref={wrap} style={{ '--sheet-h': `${rowH + 4}px` }}>
      <div ref={host} style={{ paddingLeft: '12px' }} />
      {error && <p style={{ padding: '16px' }}>{error}</p>}
    </div>
  );
}
