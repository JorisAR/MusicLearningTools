// A scrollable canvas with one set of gestures for mouse and touch. Used by Arrange and Edit.
//   Mouse: drag things directly, wheel to scroll, Shift+wheel to pan, Ctrl+wheel to zoom.
//   Touch: swipe scrolls, pinch zooms, long-press picks something up; a selected thing drags at once.
import { useEffect, useRef } from 'preact/hooks';
import { effect } from '@preact/signals';
import { theme } from '../state';

export interface Point { x: number; y: number; vx: number; vy: number; touch: boolean }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Drag { move(p: Point): void; end?(): void }
/** `now`: start dragging at once. `hold`: on touch, only after a long press. */
export interface Grab extends Drag { when: 'now' | 'hold' }

export interface SurfaceProps {
  width: number;
  height: number;
  label: string;
  draw(g: CanvasRenderingContext2D, view: Rect): void;
  grab?(p: Point): Grab | null;
  tap?(p: Point): void;
  double?(p: Point): void;
  context?(p: Point): void;
  cursor?(p: Point): string;
  zoom?(factor: number, vx: number): void;
  onScroll?(x: number, y: number): void;
  scroller?: { current: HTMLDivElement | null };
}

export function Surface(props: SurfaceProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;
  if (props.scroller) props.scroller.current = box.current;

  const paint = useRef(() => {});
  paint.current = () => {
    const el = box.current;
    const cv = canvas.current;
    if (!el || !cv || !el.clientWidth) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
    }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    live.current.draw(g, { x: el.scrollLeft, y: el.scrollTop, w, h });
  };

  // Repaint when anything the draw function reads changes, and after every render.
  useEffect(() => effect(() => { theme.value; paint.current(); }));

  useEffect(() => {
    const el = box.current!;
    if (props.scroller) props.scroller.current = el;
    const ro = new ResizeObserver(() => paint.current());
    ro.observe(el);
    const scroll = () => { live.current.onScroll?.(el.scrollLeft, el.scrollTop); paint.current(); };
    el.addEventListener('scroll', scroll, { passive: true });

    let drag: Drag | null = null;
    let down: { p: Point; id: number; moved: boolean; grab: Grab | null } | null = null;
    let hold = 0;
    let lastTap = { t: 0, x: 0, y: 0 };
    let pinch: { d: number } | null = null;
    const point = (e: { clientX: number; clientY: number }, touch: boolean): Point => {
      const r = el.getBoundingClientRect();
      const vx = e.clientX - r.left;
      const vy = e.clientY - r.top;
      return { x: vx + el.scrollLeft, y: vy + el.scrollTop, vx, vy, touch };
    };
    const finish = () => {
      clearTimeout(hold);
      drag?.end?.();
      drag = null;
      down = null;
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || down || pinch) return;
      const touch = e.pointerType !== 'mouse';
      const p = point(e, touch);
      const grab = live.current.grab?.(p) ?? null;
      down = { p, id: e.pointerId, moved: false, grab };
      if (!grab) return;
      if (!touch || grab.when === 'now') {
        if (!touch) el.setPointerCapture(e.pointerId);
        drag = grab;
      } else
        hold = window.setTimeout(() => {
          if (!down || down.moved) return;
          drag = grab;
          down.moved = true; // a long press is not a tap
          navigator.vibrate?.(12);
        }, 350);
    };
    const onMove = (e: PointerEvent) => {
      if (!down) {
        if (e.pointerType === 'mouse' && live.current.cursor) el.style.cursor = live.current.cursor(point(e, false));
        return;
      }
      if (e.pointerId !== down.id) return;
      const p = point(e, down.p.touch);
      if (!down.moved && Math.hypot(p.vx - down.p.vx, p.vy - down.p.vy) > (p.touch ? 8 : 4)) {
        down.moved = true;
        clearTimeout(hold);
      }
      if (drag && down.moved) drag.move(p);
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      const { p, moved } = down;
      finish();
      if (moved) return;
      const now = performance.now();
      if (live.current.double && now - lastTap.t < 320 && Math.hypot(p.vx - lastTap.x, p.vy - lastTap.y) < 24) {
        lastTap.t = 0;
        live.current.double(p);
      } else {
        lastTap = { t: now, x: p.vx, y: p.vy };
        live.current.tap?.(p);
      }
    };
    const onContext = (e: MouseEvent) => {
      e.preventDefault();
      if (!down) live.current.context?.(point(e, false));
    };
    const spread = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      finish();
      pinch = { d: spread(e) };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        const d = spread(e);
        const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2 - el.getBoundingClientRect().left;
        if (Math.abs(d / pinch.d - 1) > 0.02) {
          live.current.zoom?.(d / pinch.d, mid);
          pinch.d = d;
        }
      } else if (drag) e.preventDefault(); // we own this gesture; don't scroll
    };
    const onTouchEnd = (e: TouchEvent) => { if (e.touches.length < 2) pinch = null; };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        // A plain wheel pans sideways when there is nothing to scroll up or down.
        if (!e.shiftKey && !e.deltaX && el.scrollHeight <= el.clientHeight + 1) {
          e.preventDefault();
          el.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 30 : 1);
        }
        return;
      }
      e.preventDefault();
      live.current.zoom?.(Math.exp(-e.deltaY / 300), point(e, false).vx);
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('contextmenu', onContext);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { ro.disconnect(); clearTimeout(hold); };
  }, []);

  return (
    <div class="surface" ref={box} tabIndex={0} role="application" aria-label={props.label}>
      <div class="surface-size" style={{ width: `${props.width}px`, height: `${props.height}px` }}>
        <canvas ref={canvas} />
      </div>
    </div>
  );
}

// --- canvas helpers ---------------------------------------------------------------------------

let cache: { theme: string; c: Record<string, string> } | null = null;
/** Theme colors for canvas drawing. */
export function ink(): Record<'bg' | 'panel' | 'raise' | 'line' | 'text' | 'dim' | 'accent' | 'cool' | 'well', string> {
  if (cache?.theme !== theme.value) {
    const s = getComputedStyle(document.documentElement);
    const c: Record<string, string> = {};
    for (const k of ['bg', 'panel', 'raise', 'line', 'text', 'dim', 'accent', 'cool', 'well']) c[k] = s.getPropertyValue(`--${k}`).trim();
    cache = { theme: theme.value, c };
  }
  return cache!.c as any;
}
export function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const bw = Math.max(0.5, w);
  const bh = Math.max(0.5, h);
  g.beginPath();
  g.roundRect(x, y, bw, bh, Math.min(r, bw / 2, bh / 2));
}
export const FONT = '"Instrument Sans Variable", system-ui, sans-serif';
export const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(m % 12);
