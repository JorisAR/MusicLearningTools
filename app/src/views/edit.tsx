// Edit: the piano roll (or drum grid) for the selected pattern, with its settings beside it.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Surface, ink, box, FONT, isBlack, type Grab, type Point, type Rect } from '../ui/surface';
import { Scroller, IconButton, Select, Stepper } from '../ui/bits';
import { PatternPanel, change } from './pattern';
import { freeze } from '../ops';
import { scalePcs } from './play';
import { song, compiled, currentClip, tick, selectedNote, selectClip, seekTick, endGesture, pref } from '../state';
import { barAt, chordAt, prefersFlats } from '../compile';
import { DRUM_ROWS, preview } from '../audio';
import { TRACK_COLORS, type Note } from '../model';
import { pretty, noteName } from '@engine/lib/theory.js';

const GUTTER = 52;
const TOP = 28;
const GRIDS: [string, string][] = [['480', '1/4'], ['240', '1/8'], ['160', '1/8 triplet'], ['120', '1/16'], ['80', '1/16 triplet'], ['60', '1/32']];
const zoom = pref('rollZoom', 0.14);
const grid = pref('grid', '120');

export function Edit() {
  const cur = currentClip.value;
  const s = song.value;
  const [panel, setPanel] = useState(false);
  const all = s.tracks.flatMap((t) => [...t.clips].sort((a, b) => a.at - b.at).map((c) => [c.id, `${t.name}: ${s.patterns[c.pattern].name} (bar ${barAt(compiled.value.bars, c.at).index + 1})`] as [string, string]));
  if (!all.length) return <div class="view"><p class="empty" style={{ margin: '24px' }}>There is nothing to edit yet. Add a pattern in Arrange first.</p></div>;
  return (
    <div class="view">
      <Scroller class="bar-tools">
        <Select label="Pattern to edit" value={cur?.clip.id ?? ''} options={cur ? all : [['', 'Pick a pattern…'], ...all]} onChange={(v) => v && selectClip(v)} />
        {cur && <NoteTools />}
      </Scroller>
      <div class="arrange">
        {cur ? <Roll key={cur.clip.id} /> : <p class="empty" style={{ margin: '24px', flex: 1, alignSelf: 'start' }}>Pick a pattern above to edit it.</p>}
        <aside class={`side inspector ${panel ? 'open' : ''}`} aria-label="Pattern settings">
          {panel && <div class="sheet-head phone-only"><h2>Pattern</h2><IconButton icon="x" label="Close" onClick={() => setPanel(false)} /></div>}
          <PatternPanel />
        </aside>
      </div>
      {cur && !panel && <div class="clip-bar"><b>{cur.pattern.name}</b><button type="button" class="btn small quiet" onClick={() => setPanel(true)}>Settings</button></div>}
    </div>
  );
}

function deleteNote() {
  const i = selectedNote.value;
  if (i == null) return;
  selectedNote.value = null;
  change((p) => p.notes.splice(i, 1));
}

function NoteTools() {
  const { pattern: p, clip } = currentClip.value!;
  const c = compiled.value;
  if (p.type !== 'notes') return <button type="button" class="btn small quiet" onClick={() => freeze(clip.id)}>Convert to notes to edit</button>;
  const n = selectedNote.value != null ? p.notes[selectedNote.value] : null;
  const bar = barAt(c.bars, clip.at);
  const beat = 1920 / bar.meter.den;
  return (
    <>
      <label>Grid <Select label="Grid" value={grid.value} options={GRIDS} onChange={(v) => (grid.value = v)} /></label>
      <label>Length in beats <Stepper label="Pattern length in beats" min={1} max={10000} value={Math.round((p.len / beat) * 100) / 100} onChange={(v) => change((d) => { d.len = Math.max(60, Math.round(v * beat)); }, 'len')} /></label>
      <IconButton icon="trash" label="Delete note" disabled={!n} onClick={deleteNote} />
      <label>Loudness <input type="range" min={1} max={127} aria-label="Note loudness" disabled={!n} value={n?.vel ?? 90} style={{ width: '90px' }}
        onInput={(e) => { const v = +e.currentTarget.value; const i = selectedNote.value!; change((d) => { d.notes[i].vel = v; }, `vel${i}`); }} onChange={endGesture} /></label>
    </>
  );
}

function Roll() {
  const cur = currentClip.value!;
  const { clip, pattern: p, track } = cur;
  const c = compiled.value;
  const ti = song.value.tracks.findIndex((t) => t.id === track.id);
  const drums = track.kind === 'drums';
  const editable = p.type === 'notes';
  const scroller = useRef<HTMLDivElement | null>(null);
  const lastDur = useRef(+grid.value * 2);
  const z = zoom.value;
  const g0 = +grid.value;

  // Notes in pattern time. Generated patterns show what this clip plays.
  const notes: Note[] = editable ? p.notes : c.byTrack[ti].filter((n) => n.clip === clip.id).map((n) => ({ at: n.tick - clip.at, dur: n.dur, pitch: n.pitch, vel: n.vel }));
  const len = editable ? p.len : clip.dur;
  const extra = drums ? [...new Set(notes.map((n) => n.pitch))].filter((x) => !DRUM_ROWS.some((r) => r.pitch === x)) : [];
  const rows = drums ? [...DRUM_ROWS, ...extra.map((pitch) => ({ pitch, name: `Drum ${pitch}` }))] : Array.from({ length: 88 }, (_, i) => ({ pitch: 108 - i, name: '' }));
  const RH = drums ? 34 : 18;
  const DW = Math.min(RH * 0.7, Math.max(7, 120 * z - 2)); // a drum hit never covers the next 16th
  const rowOf = (pitch: number) => rows.findIndex((r) => r.pitch === pitch);
  const height = TOP + rows.length * RH;
  const width = GUTTER + (len + 480) * z;

  const X = (t: number) => GUTTER + t * z;
  const hit = (q: Point) => {
    const pad = q.touch ? 6 : 1;
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      const y = TOP + rowOf(n.pitch) * RH;
      const w = drums ? DW : Math.max(8, n.dur * z);
      if (q.y >= y - (q.touch ? 3 : 0) && q.y <= y + RH + (q.touch ? 3 : 0) && q.x >= X(n.at) - pad && q.x <= X(n.at) + w + pad) return { i, edge: !drums && q.x > X(n.at) + w - Math.min(q.touch ? 18 : 8, w / 3) };
    }
    return null;
  };
  const snap = (t: number, round = Math.round) => Math.max(0, round(t / g0) * g0);
  const hear = (pitch: number) => preview(track.instrument, [pitch], 0.35, 0, track.fx, song.value.tempos[0].bpm);
  const inRoll = (q: Point) => q.vy > TOP && q.vx > GUTTER;

  const grab = (q: Point): Grab | null => {
    if (!editable || !inRoll(q)) return null;
    const h = hit(q);
    if (!h) return null;
    const start = { ...notes[h.i] };
    let heard = start.pitch;
    return {
      when: selectedNote.value === h.i ? 'now' : 'hold',
      move(r) {
        selectedNote.value = h.i;
        const d = (r.x - q.x) / z;
        if (h.edge) {
          const dur = Math.max(g0 / 2, snap(start.at + start.dur + d) - start.at);
          lastDur.current = dur;
          return change((x) => { x.notes[h.i].dur = dur; }, `dur${h.i}`);
        }
        const row = rows[Math.max(0, Math.min(rows.length - 1, Math.floor((r.y - TOP) / RH)))];
        const at = Math.min(len - 1, Math.max(0, start.at + Math.round(d / g0) * g0));
        if (row.pitch !== heard) hear((heard = row.pitch));
        change((x) => { Object.assign(x.notes[h.i], { at, pitch: row.pitch }); }, `move${h.i}`);
      },
      end: endGesture,
    };
  };
  const tap = (q: Point) => {
    if (q.vy <= TOP) return seekTick(clip.at + (q.x - GUTTER) / z);
    const row = rows[Math.floor((q.y - TOP) / RH)];
    if (!row) return;
    if (q.vx <= GUTTER) return hear(row.pitch);
    const h = hit(q);
    if (h) {
      hear(notes[h.i].pitch);
      if (drums && editable) { selectedNote.value = null; return change((x) => x.notes.splice(h.i, 1)); } // a drum grid toggles
      selectedNote.value = editable ? h.i : null;
      return;
    }
    if (!editable) return;
    if (selectedNote.value != null && !drums && q.touch) return void (selectedNote.value = null);
    const at = snap((q.x - GUTTER) / z, Math.floor);
    if (at >= len) return;
    change((x) => { x.notes.push({ at, dur: drums ? 60 : Math.min(lastDur.current, len - at), pitch: row.pitch, vel: 92 }); });
    if (!drums) selectedNote.value = notes.length;
    hear(row.pitch);
  };
  const remove = (q: Point) => {
    const h = editable && inRoll(q) && hit(q);
    if (h) { selectedNote.value = h.i; deleteNote(); }
  };
  const setZoom = (f: number, vx: number) => {
    const el = scroller.current;
    const at = ((el?.scrollLeft ?? 0) + vx - GUTTER) / zoom.value;
    zoom.value = Math.min(1, Math.max(0.03, zoom.value * f));
    requestAnimationFrame(() => { if (el) el.scrollLeft = at * zoom.value + GUTTER - vx; });
  };

  useEffect(() => { // open on the notes, or on middle C
    const el = scroller.current;
    if (!el || drums) return;
    const mid = notes.length ? notes.slice(0, 200).reduce((a, n) => a + n.pitch, 0) / Math.min(200, notes.length) : 64;
    el.scrollTop = TOP + (108 - mid) * RH - el.clientHeight / 2;
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const i = selectedNote.value;
      if (i == null || (e.target as HTMLElement).matches?.('input,textarea,select') || document.querySelector('dialog[open]')) return;
      const act: Record<string, () => void> = {
        Delete: deleteNote, Backspace: deleteNote, Escape: () => { selectedNote.value = null; },
        ArrowUp: () => shift(e.shiftKey ? 12 : 1, 0), ArrowDown: () => shift(e.shiftKey ? -12 : -1, 0),
        ArrowLeft: () => shift(0, -g0), ArrowRight: () => shift(0, g0),
      };
      if (!act[e.key] || e.ctrlKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      act[e.key]();
    };
    const shift = (dp: number, dt: number) => change((x) => { const n = x.notes[selectedNote.value!]; if (!n) return; n.pitch = Math.max(21, Math.min(108, n.pitch + dp)); n.at = Math.max(0, Math.min(len - 1, n.at + dt)); }, 'nudge');
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [g0, len]);

  const draw = (g: CanvasRenderingContext2D, v: Rect) => {
    const k = ink();
    const sx = (t: number) => X(t) - v.x;
    const sy = (r: number) => TOP + r * RH - v.y;
    const col = TRACK_COLORS[track.color];
    const cc = compiled.value;
    g.fillStyle = k.well;
    g.fillRect(0, 0, v.w, v.h);
    const r0 = Math.max(0, Math.floor((v.y) / RH) - 1);
    const r1 = Math.min(rows.length, Math.ceil((v.y + v.h) / RH) + 1);
    for (let r = r0; r < r1; r++) {
      const pitch = rows[r].pitch;
      if (!drums && !isBlack(pitch)) { g.fillStyle = k.panel; g.globalAlpha = 0.75; g.fillRect(0, sy(r), v.w, RH); g.globalAlpha = 1; }
      g.fillStyle = k.line;
      g.globalAlpha = drums || pitch % 12 === 0 ? 1 : 0.4;
      g.fillRect(0, sy(r) + RH - 1, v.w, 1);
      g.globalAlpha = 1;
    }
    // chord tones of whatever plays at that moment
    if (!drums)
      for (const ch of cc.chords) {
        const a = ch.tick - clip.at;
        const b = ch.end - clip.at;
        if (b <= 0 || a >= len) continue;
        const x0 = sx(Math.max(0, a));
        const x1 = sx(Math.min(len, b));
        if (x1 < 0 || x0 > v.w) continue;
        g.fillStyle = k.cool;
        g.globalAlpha = 0.11;
        for (let r = r0; r < r1; r++) if (ch.chord.tones.some((t: any) => t.pc === rows[r].pitch % 12)) g.fillRect(x0, sy(r), x1 - x0, RH - 1);
        g.globalAlpha = 1;
      }
    // grid: snap lines, beats, bars
    const first = barAt(cc.bars, clip.at);
    if (g0 * z > 7) { g.fillStyle = k.line; g.globalAlpha = 0.45; for (let t = 0; t <= len; t += g0) { const x = sx(t); if (x > GUTTER && x < v.w) g.fillRect(x, TOP, 1, v.h); } g.globalAlpha = 1; }
    for (let i = first.index; i < cc.bars.length && cc.bars[i].tick < clip.at + len; i++) {
      const b = cc.bars[i];
      const beat = 1920 / b.meter.den;
      for (let j = 0; j < b.meter.num; j++) {
        const x = sx(b.tick - clip.at + j * beat);
        if (x < 0 || x > v.w) continue;
        g.fillStyle = j ? k.line : k.dim;
        g.globalAlpha = j ? 1 : 0.6;
        g.fillRect(x, TOP, 1, v.h);
        g.globalAlpha = 1;
      }
    }
    // past the end
    g.fillStyle = k.bg;
    g.globalAlpha = 0.7;
    g.fillRect(sx(len), TOP, Math.max(0, v.w - sx(len)), v.h);
    g.globalAlpha = 1;

    const local = tick.value - clip.at;
    const inside = local >= 0 && local < clip.dur;
    const at = editable ? local % len : local;
    g.textBaseline = 'middle';
    notes.forEach((n, i) => {
      const x = sx(n.at);
      const w = drums ? DW : Math.max(5, n.dur * z - 1);
      const y = sy(rowOf(n.pitch));
      if (x > v.w || x + w < 0 || y > v.h || y + RH < 0) return;
      const sel = i === selectedNote.value;
      const on = inside && n.at <= at && n.at + n.dur > at;
      g.fillStyle = col;
      g.globalAlpha = on || sel ? 1 : 0.45 + (n.vel / 127) * 0.45;
      box(g, x, y + (drums ? 5 : 1), w, RH - (drums ? 11 : 3), drums ? 6 : 4);
      g.fill();
      g.globalAlpha = 1;
      if (sel) { g.strokeStyle = k.text; g.lineWidth = 2; g.stroke(); }
      if (!drums && w > 26) { g.fillStyle = '#101010'; g.font = `600 10.5px ${FONT}`; g.fillText(pretty(noteName(n.pitch, prefersFlats(first))), x + 4, y + RH / 2); }
    });
    if (inside) { g.fillStyle = k.accent; g.fillRect(sx(at) - 0.75, 0, 1.5, v.h); }

    // key names
    const scale = chordAt(cc, tick.value)?.scale;
    const pcs = scale ? scalePcs(scale) : null;
    for (let r = r0; r < r1; r++) {
      const pitch = rows[r].pitch;
      const y = sy(r);
      if (drums) {
        g.fillStyle = k.panel; g.fillRect(0, y, GUTTER, RH - 1);
        g.fillStyle = k.text; g.font = `550 11px ${FONT}`; g.fillText(rows[r].name.replace('-hat', ' hat').replace('Open hat', 'Open'), 5, y + RH / 2);
        continue;
      }
      const b = isBlack(pitch);
      g.fillStyle = b ? '#1b2628' : '#f3f1ea';
      g.fillRect(0, y, GUTTER, RH - 1);
      if (pcs?.has(pitch % 12)) { g.fillStyle = b ? '#7fa8a3' : '#7d9a96'; g.beginPath(); g.arc(GUTTER - 9, y + RH / 2, 3, 0, 7); g.fill(); }
      if (pitch % 12 === 0) { g.fillStyle = '#3c4645'; g.font = `600 11px ${FONT}`; g.fillText(`C${pitch / 12 - 1}`, 6, y + RH / 2); }
    }
    // ruler
    g.fillStyle = k.panel;
    g.fillRect(0, 0, v.w, TOP);
    g.fillStyle = k.line;
    g.fillRect(0, TOP - 1, v.w, 1);
    g.font = `550 12px ${FONT}`;
    let edge = GUTTER;
    for (const ch of cc.chords) {
      const x = sx(Math.max(0, ch.tick - clip.at));
      if (ch.end <= clip.at || ch.tick >= clip.at + len || x < edge) continue;
      g.fillStyle = k.text;
      const label = pretty(ch.sym);
      g.fillText(label, x + 4, TOP / 2);
      edge = x + g.measureText(label).width + 12;
    }
    g.fillStyle = k.panel;
    g.fillRect(0, 0, GUTTER, TOP - 1);
  };

  return (
    <Surface scroller={scroller} width={width} height={height} label={drums ? 'Drum grid' : 'Piano roll'} draw={draw} grab={grab} tap={tap} zoom={setZoom} context={remove}
      double={(q) => (drums ? tap(q) : remove(q))}
      cursor={(q) => { if (!editable || !inRoll(q)) return 'default'; const h = hit(q); return h ? (h.edge ? 'ew-resize' : 'grab') : 'cell'; }} />
  );
}
