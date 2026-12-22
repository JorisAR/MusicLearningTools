// Arrange: tracks down, time across, patterns placed on the grid.
import { useEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { Surface, ink, box, FONT, type Point, type Rect, type Grab } from '../ui/surface';
import { Scroller, Icon, IconButton, Sheet, Field, Select, Stepper, TextInput } from '../ui/bits';
import { Effects } from './effects';
import { PatternPanel } from './pattern';
import { SectionSheet, partsOf, partAt, transposeSong } from './section';
import { exportSong } from './songs';
import { SaveAudio } from './audiofile';
import { song, compiled, tick, playing, loop, seekTick, edit, endGesture, tweak, selectedClip, selectedTrack, selectClip, currentClip, findClip, nowBar, pref, togglePlay, undo, canUndo } from '../state';
import { addTrack, addPattern, placePattern, deleteTrack, repeatClip, deleteClip, addPlayer, revary, rechord, type Idea, type PatternType } from '../ops';
import { barAt, type PlayNote } from '../compile';
import { INSTRUMENTS, KITS, instrumentLabel, isBass, preview } from '../audio';
import { TRACK_COLORS, type Clip, type Track } from '../model';
import { SCALES, pretty } from '@engine/lib/theory.js';

const ROW = 68;
const STRIP = 26; // sections
const TOP = STRIP + 54; // sections, ruler and chord names
const zoom = pref('arrangeZoom', 0.035); // pixels per tick
const scrollY = signal(0);

export function Arrange({ goEdit }: { goEdit: () => void }) {
  const s = song.value;
  const c = compiled.value;
  const scroller = useRef<HTMLDivElement | null>(null);
  const [adding, setAdding] = useState<{ track: string; at: number } | null>(null);
  const [newTrackOpen, setNewTrack] = useState(false);
  const [trackOpen, setTrackOpen] = useState<string | null>(null);
  const [songOpen, setSongOpen] = useState(false);
  const [diceOpen, setDiceOpen] = useState(false);
  const [sectionOpen, setSection] = useState<number | null>(null);
  const [panel, setPanel] = useState(false); // phones: the pattern panel is a sheet
  const [snap, setSnap] = useState<'bar' | 'beat'>('bar');
  const z = zoom.value;

  const tail = c.bars[c.bars.length - 1].len * 8; // empty space to build into
  const width = (c.length + tail) * z;
  const height = TOP + s.tracks.length * ROW + 60;

  const snapTick = (t: number, round = Math.round) => {
    const last = c.bars[c.bars.length - 1];
    if (t >= c.length) return c.length + Math.max(0, round((t - c.length) / last.len)) * last.len;
    const b = barAt(c.bars, Math.max(0, t));
    const unit = snap === 'bar' ? b.len : 1920 / b.meter.den;
    return b.tick + Math.min(b.len, round((Math.max(0, t) - b.tick) / unit) * unit);
  };
  const rowAt = (y: number) => Math.floor((y - TOP) / ROW);
  const hit = (p: Point): { clip: Clip; track: Track; edge: boolean } | null => {
    const t = s.tracks[rowAt(p.y)];
    if (!t || p.vy < TOP) return null;
    const pad = p.touch ? 6 : 0;
    const x = p.x;
    const clip = [...t.clips].reverse().find((k) => x >= k.at * z - pad && x <= (k.at + k.dur) * z + pad);
    if (!clip) return null;
    const right = (clip.at + clip.dur) * z;
    const grip = Math.min(p.touch ? 26 : 10, (clip.dur * z) / 3);
    return { clip, track: t, edge: x > right - grip };
  };

  const dragClip = (h: NonNullable<ReturnType<typeof hit>>, p: Point): Grab => {
    const start = { ...h.clip };
    const from = p.x;
    const id = h.clip.id;
    return {
      when: selectedClip.value === id ? 'now' : 'hold',
      move(q) {
        if (selectedClip.value !== id) selectClip(id);
        const d = (q.x - from) / z;
        if (h.edge) {
          const end = snapTick(start.at + start.dur + d);
          const b = barAt(c.bars, start.at);
          const min = snap === 'bar' ? b.len : 1920 / b.meter.den;
          return edit((x) => { findClip(x, id)!.clip.dur = Math.max(min, end - start.at); }, `size${id}`);
        }
        const at = snapTick(start.at + d);
        const row = Math.max(0, Math.min(song.value.tracks.length - 1, rowAt(q.y)));
        edit((x) => {
          const f = findClip(x, id)!;
          f.clip.at = at;
          const to = x.tracks[row];
          if (to.id !== f.track.id && to.kind === f.track.kind) {
            f.track.clips = f.track.clips.filter((k) => k.id !== id);
            to.clips.push(f.clip);
          }
        }, `move${id}`);
      },
      end: endGesture,
    };
  };

  const grab = (p: Point): Grab | null => {
    if (p.vy < STRIP) return null;
    if (p.vy < TOP) {
      const a = snapTick(p.x / z, Math.floor);
      return {
        when: 'now',
        move(q) {
          const b = snapTick(q.x / z);
          if (a !== b) loop.value = { a: Math.min(a, b), b: Math.max(a, b) };
        },
      };
    }
    const h = hit(p);
    return h && dragClip(h, p);
  };
  const tap = (p: Point) => {
    if (p.vy < STRIP) return setSection(partAt(c, Math.min(p.x / z, c.length - 1)));
    if (p.vy < TOP) return seekTick(p.x / z);
    const h = hit(p);
    if (h) {
      selectClip(h.clip.id);
      return;
    }
    const t = s.tracks[rowAt(p.y)];
    if (!t) return selectClip(null);
    selectedTrack.value = t.id;
    if (selectedClip.value) return selectClip(null);
    setAdding({ track: t.id, at: snapTick(p.x / z, Math.floor) });
  };

  const setZoom = (f: number, vx: number) => {
    const el = scroller.current;
    const at = ((el?.scrollLeft ?? 0) + vx) / zoom.value;
    zoom.value = Math.min(0.4, Math.max(0.004, zoom.value * f));
    requestAnimationFrame(() => { if (el) el.scrollLeft = at * zoom.value - vx; });
  };

  useEffect(() => { // first look: fit the song, but keep clips big enough to grab
    const el = scroller.current;
    if (el && c.length * z < el.clientWidth * 0.5) zoom.value = Math.min(0.08, el.clientWidth / (c.length * 1.1));
  }, [s.id]);
  const px = tick.value * z;
  useEffect(() => { // keep the playhead in sight
    const el = scroller.current;
    if (el && playing.value && (px < el.scrollLeft || px > el.scrollLeft + el.clientWidth - 40)) el.scrollLeft = px - 60;
  }, [playing.value && Math.floor(px / 20)]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || !selectedClip.value || (e.target as HTMLElement).matches?.('input,textarea,select') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      deleteClip(selectedClip.value);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const draw = (g: CanvasRenderingContext2D, v: Rect) => {
    const k = ink();
    const cc = compiled.value;
    const ss = song.value;
    const X = (t: number) => t * z - v.x;
    const from = v.x / z;
    const to = (v.x + v.w) / z;
    g.fillStyle = k.well;
    g.fillRect(0, 0, v.w, v.h);

    // rows
    ss.tracks.forEach((t, i) => {
      const y = TOP + i * ROW - v.y;
      if (y > v.h || y + ROW < TOP) return;
      if (t.id === selectedTrack.value) { g.fillStyle = k.panel; g.fillRect(0, y, v.w, ROW); }
      g.fillStyle = k.line;
      g.fillRect(0, y + ROW - 1, v.w, 1);
    });

    // bar lines; skip some when they get too dense
    const last = cc.bars[cc.bars.length - 1];
    const total = cc.bars.length + 8;
    const tickOf = (i: number) => (i < cc.bars.length ? cc.bars[i].tick : cc.length + (i - cc.bars.length) * last.len);
    let every = 1;
    while (last.len * z * every < 26) every *= 2;
    for (let i = 0; i <= total; i += every) {
      const t = tickOf(i);
      if (t < from - last.len || t > to) continue;
      g.fillStyle = k.line;
      g.globalAlpha = i % (every * 4) === 0 ? 1 : 0.5;
      g.fillRect(X(t), 0, 1, v.h);
      g.globalAlpha = 1;
    }
    g.fillStyle = k.bg;
    g.globalAlpha = 0.5;
    g.fillRect(X(cc.length), 0, Math.max(0, v.w - X(cc.length)), v.h);
    g.globalAlpha = 1;

    // clips
    ss.tracks.forEach((t, i) => {
      const y = TOP + i * ROW - v.y;
      if (y > v.h || y + ROW < TOP) return;
      const col = TRACK_COLORS[t.color];
      for (const clip of t.clips) {
        if (clip.at > to || clip.at + clip.dur < from) continue;
        const p = ss.patterns[clip.pattern];
        const x = X(clip.at);
        const w = clip.dur * z;
        const sel = clip.id === selectedClip.value;
        g.save();
        box(g, x + 1, y + 4, w - 2, ROW - 9, 7);
        g.clip();
        g.fillStyle = k.raise;
        g.fillRect(x, y, w, ROW);
        g.fillStyle = col;
        g.globalAlpha = t.mute ? 0.08 : sel ? 0.4 : 0.24;
        g.fillRect(x, y, w, ROW);
        g.globalAlpha = 1;
        g.fillStyle = col;
        g.globalAlpha = t.mute ? 0.4 : 1;
        paintNotes(g, cc.byTrack[i], clip, t.kind === 'drums', X, z, y + 24, ROW - 36, v.w);
        // where the pattern starts over
        g.fillStyle = k.text;
        g.globalAlpha = 0.28;
        if ((p.type === 'notes' || p.type === 'chords') && p.len * z > 7) for (let r = clip.at + p.len; r < clip.at + clip.dur - 5; r += p.len) g.fillRect(X(r), y + 8, 1, ROW - 17);
        g.globalAlpha = t.mute ? 0.5 : 1;
        g.fillStyle = k.text;
        g.font = `600 12px ${FONT}`;
        g.textBaseline = 'middle';
        const src = p.type === 'follow' ? ss.tracks.find((q) => q.id === p.harmony) : null;
        const label = p.type === 'follow' ? `${p.name}${cc.broken.has(p.id) ? ' (nothing to follow)' : src ? `, after ${src.name}` : ''}` : p.name;
        if (w > 26) g.fillText(label, Math.max(x + 8, 8), y + 15);
        g.restore();
        if (sel) {
          box(g, x + 1.5, y + 4.5, w - 3, ROW - 10, 7);
          g.strokeStyle = k.text;
          g.lineWidth = 2;
          g.stroke();
          if (w > 30) { g.fillStyle = k.text; box(g, x + w - 9, y + ROW / 2 - 10, 4, 20, 2); g.fill(); }
        }
      }
    });

    // who follows whom
    ss.tracks.forEach((t, i) => t.clips.forEach((clip) => {
      const p = ss.patterns[clip.pattern];
      if (p.type !== 'follow' || clip.at * z < v.x - 30 || clip.at > to) return;
      const strong = clip.id === selectedClip.value;
      for (const [id, dash] of [[p.harmony, false], [p.role === 'double' ? null : p.rhythmFrom, true]] as const) {
        const j = ss.tracks.findIndex((q) => q.id === id);
        if (j < 0) continue;
        const x = X(clip.at) + (dash ? 14 : 6);
        const y0 = TOP + j * ROW + ROW / 2 - v.y + (j < i ? ROW / 2 - 8 : -ROW / 2 + 8);
        const y1 = TOP + i * ROW + (j < i ? 6 : ROW - 7) - v.y;
        g.strokeStyle = g.fillStyle = TRACK_COLORS[ss.tracks[j].color];
        g.globalAlpha = strong ? 1 : 0.6;
        g.lineWidth = strong ? 2.5 : 1.5;
        g.setLineDash(dash ? [3, 3] : []);
        g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
        g.setLineDash([]);
        g.beginPath(); g.arc(x, y0, strong ? 4 : 3, 0, 7); g.fill();
        g.globalAlpha = 1;
      }
    }));

    // ruler, sections, chords
    g.fillStyle = k.panel;
    g.fillRect(0, 0, v.w, TOP);
    g.fillStyle = k.line;
    g.fillRect(0, TOP - 1, v.w, 1);
    partsOf(cc).forEach((part, i, all) => {
      const x = X(part.tick);
      const w = (part.end - part.tick) * z;
      if (x > v.w || x + w < 0) return;
      const b = cc.bars[part.bar];
      const before = all[i - 1] && cc.bars[all[i - 1].bar];
      g.save();
      box(g, x + 1, 3, w - 2, STRIP - 5, 5);
      g.clip();
      g.fillStyle = k.raise;
      g.fillRect(x, 0, w, STRIP);
      g.fillStyle = k.accent;
      g.fillRect(x + 1, 0, 3, STRIP);
      g.textBaseline = 'middle';
      g.font = `650 12px ${FONT}`;
      g.fillStyle = part.name ? k.text : k.dim;
      const name = part.name || 'Whole song';
      const tx = Math.max(x + 10, 8);
      g.fillText(name, tx, STRIP / 2 + 1);
      const nw = g.measureText(name).width;
      // Say what changes here.
      const news = [(!before || before.key !== b.key || before.scale !== b.scale) && `${pretty(b.key)} ${SCALES[b.scale]?.name.toLowerCase()}`, (!before || before.meter.num !== b.meter.num || before.meter.den !== b.meter.den) && `${b.meter.num}/${b.meter.den}`].filter(Boolean).join(', ');
      g.font = `500 12px ${FONT}`;
      g.fillStyle = k.dim;
      g.fillText(news, tx + nw + 8, STRIP / 2 + 1);
      g.restore();
    });
    if (loop.value) {
      g.fillStyle = k.cool;
      g.globalAlpha = 0.35;
      g.fillRect(X(loop.value.a), STRIP, (loop.value.b - loop.value.a) * z, 28);
      g.globalAlpha = 0.07;
      g.fillRect(X(loop.value.a), TOP, (loop.value.b - loop.value.a) * z, v.h);
      g.globalAlpha = 1;
    }
    g.textBaseline = 'middle';
    let numbers = every;
    while (last.len * z * numbers < 40) numbers *= 2;
    for (let i = 0; i <= total; i += numbers) {
      const t = tickOf(i);
      if (t < from - last.len * 8 || t > to) continue;
      g.fillStyle = k.dim;
      g.font = `500 12px ${FONT}`;
      g.fillRect(X(t), STRIP + 20, 1, 8);
      g.fillText(String(i + 1), X(t) + 5, STRIP + 14);
    }
    g.font = `550 12px ${FONT}`;
    let edge = -99;
    for (const ch of cc.chords) {
      const x = X(ch.tick);
      if (ch.end < from || ch.tick > to || x < edge) continue;
      g.fillStyle = ch.exact ? k.text : k.dim;
      const label = pretty(ch.sym);
      g.fillText(label, x + 5, STRIP + 41);
      edge = x + g.measureText(label).width + 12;
    }

    const at = X(tick.value);
    g.fillStyle = k.accent;
    g.fillRect(at - 0.75, STRIP, 1.5, v.h);
    g.beginPath(); g.moveTo(at - 6, STRIP); g.lineTo(at + 6, STRIP); g.lineTo(at, STRIP + 9); g.fill();
  };

  const sel = currentClip.value;
  return (
    <div class="view">
      <Scroller class="bar-tools">
        <button type="button" class="btn small" onClick={() => setNewTrack(true)}><Icon name="plus" size={16} />Track</button>
        <button type="button" class="btn small quiet" title="Settings of the section at the playhead" onClick={() => setSection(partAt(c, tick.value))}>{pretty(nowBar.value.key)} {SCALES[nowBar.value.scale]?.name.toLowerCase()} · {nowBar.value.meter.num}/{nowBar.value.meter.den} · {Math.round((s.tempos.findLast((t) => t.at <= nowBar.value.tick) ?? s.tempos[0]).bpm)} bpm</button>
        <IconButton icon="dice" label="Randomize" onClick={() => setDiceOpen(true)} />
        <IconButton icon="gear" label="Song settings" onClick={() => setSongOpen(true)} />
        <label>Snap <Select label="Snap" value={snap} options={[['bar', 'Bar'], ['beat', 'Beat']]} onChange={(v) => setSnap(v as 'bar')} /></label>
        <IconButton icon="minus" label="Zoom out" onClick={() => setZoom(1 / 1.4, 100)} />
        <IconButton icon="plus" label="Zoom in" onClick={() => setZoom(1.4, 100)} />
      </Scroller>
      <div class="arrange">
        <div class="heads" onWheel={(e) => scroller.current?.scrollBy(0, e.deltaY)}>
          <div class="heads-top" />
          {s.tracks.map((t, i) => (
            <div key={t.id} class={`head ${t.id === selectedTrack.value ? 'sel' : ''}`} style={{ top: `${TOP + i * ROW - scrollY.value}px`, '--tc': TRACK_COLORS[t.color] }}>
              <button type="button" class="head-name" title="Track settings" onClick={() => { selectedTrack.value = t.id; setTrackOpen(t.id); }}><b>{t.name}</b><span>{instrumentLabel(t.instrument)}</span></button>
              <div class="ms">
                <button type="button" class={t.mute ? 'on' : ''} aria-pressed={t.mute} aria-label={`Mute ${t.name}`} title="Mute" onClick={() => flip(i, 'mute')}>M</button>
                <button type="button" class={t.solo ? 'on' : ''} aria-pressed={t.solo} aria-label={`Solo ${t.name}`} title="Solo" onClick={() => flip(i, 'solo')}>S</button>
              </div>
            </div>
          ))}
        </div>
        {s.tracks.length ? (
          <Surface scroller={scroller} width={width} height={height} label="Arrangement" draw={draw} grab={grab} tap={tap} zoom={setZoom} onScroll={(_, y) => (scrollY.value = y)}
            double={(p) => { const h = hit(p); if (h) { selectClip(h.clip.id); goEdit(); } }}
            context={(p) => { const h = hit(p); if (h) { selectClip(h.clip.id); setPanel(true); } }}
            cursor={(p) => { if (p.vy < STRIP) return 'pointer'; if (p.vy < TOP) return 'text'; const h = hit(p); return h ? (h.edge ? 'ew-resize' : 'grab') : 'default'; }} />
        ) : (
          <div class="page-in" style={{ alignContent: 'start', margin: 0 }}>
            <h2>Start with a track</h2>
            <p class="hint">Pick an instrument, then add chords, notes or a beat to it. Other tracks can follow along.</p>
            <div class="row">{['piano', 'nylon', 'fingerBass', 'drums'].map((i) => <button type="button" key={i} class="btn" onClick={() => addTrack(i)}>{instrumentLabel(i)}</button>)}</div>
          </div>
        )}
        {sel && <aside class={`side inspector ${panel ? 'open' : ''}`} aria-label="Pattern settings">
          {panel && <div class="sheet-head phone-only"><h2>Pattern</h2><IconButton icon="x" label="Close" onClick={() => setPanel(false)} /></div>}
          <PatternPanel onEdit={goEdit} />
        </aside>}
      </div>
      {sel && !panel && (
        <div class="clip-bar">
          <b>{sel.pattern.name}</b>
          <IconButton icon="copy" label="Repeat after this" onClick={() => repeatClip(sel.clip.id)} />
          <IconButton icon="trash" label="Delete clip" onClick={() => deleteClip(sel.clip.id)} />
          <IconButton icon="gear" label="Pattern settings" onClick={() => setPanel(true)} />
          <button type="button" class="btn small main" onClick={goEdit}>Edit</button>
        </div>
      )}
      {adding && <AddPattern {...adding} onClose={() => setAdding(null)} />}
      {newTrackOpen && <NewTrack onClose={() => setNewTrack(false)} />}
      {trackOpen && s.tracks.some((t) => t.id === trackOpen) && <TrackSettings id={trackOpen} onClose={() => setTrackOpen(null)} />}
      {sectionOpen != null && <SectionSheet index={sectionOpen} onIndex={setSection} onClose={() => setSection(null)} />}
      {diceOpen && <Randomize onClose={() => setDiceOpen(false)} />}
      {songOpen && <SongSettings onClose={() => setSongOpen(false)} />}
    </div>
  );
}

const flip = (i: number, what: 'mute' | 'solo') => tweak({ tracks: song.value.tracks.map((t, k) => (k === i ? { ...t, [what]: !t[what] } : t)) });

/** Miniature of a clip's notes. */
function paintNotes(g: CanvasRenderingContext2D, all: PlayNote[], clip: Clip, drums: boolean, X: (t: number) => number, z: number, y: number, h: number, vw: number) {
  let lo = 127;
  let hi = 0;
  const list = all.filter((n) => n.clip === clip.id);
  for (const n of list) { if (n.pitch < lo) lo = n.pitch; if (n.pitch > hi) hi = n.pitch; }
  if (hi - lo < 10) { const mid = (hi + lo) / 2; lo = mid - 5; hi = mid + 5; }
  const nh = Math.max(2, Math.min(4, h / (hi - lo + 1)));
  for (const n of list) {
    const x = X(n.tick);
    const w = drums ? 2 : Math.max(1.5, n.dur * z - 1);
    if (x > vw || x + w < 0) continue;
    g.fillRect(x, y + h - nh - ((n.pitch - lo) / (hi - lo)) * (h - nh), w, nh);
  }
}

function AddPattern({ track, at, onClose }: { track: string; at: number; onClose: () => void }) {
  const s = song.value;
  const t = s.tracks.find((x) => x.id === track)!;
  const drums = t.kind === 'drums';
  const { bars, length } = compiled.value;
  const barNo = at < length ? barAt(bars, at).index + 1 : bars.length + 1 + Math.round((at - length) / bars[bars.length - 1].len);
  const add = (type: PatternType, idea?: Idea | 'made') => { addPattern(track, at, type, idea); onClose(); };
  const dice: [string, PatternType, Idea | 'made'][] = drums ? [['Groove', 'beat', 'made'], ['Drum notes', 'notes', 'beat']] : [['Chords', 'chords', 'made'], ['Melody', 'notes', 'melody'], ['Riff', 'notes', 'riff'], ['Follower', 'follow', 'made']];
  const kinds: [PatternType, string, string][] = drums
    ? [['beat', 'Beat', 'A drum groove in the style you choose'], ['notes', 'Notes', 'Draw your own hits']]
    : [['chords', 'Chords', 'Type a progression and choose how it’s played'], ['notes', 'Notes', 'Draw a melody or riff'], ['follow', 'Follower', 'Plays along with another track, in its own style']];
  if (isBass(t.instrument)) kinds.reverse();
  // Reuse patterns that make sense on this track.
  const old = Object.values(s.patterns).filter((p) => s.tracks.some((x) => x.kind === t.kind && x.clips.some((c) => c.pattern === p.id)));
  return (
    <Sheet title={`Add to ${t.name}, bar ${barNo}`} onClose={onClose}>
      <div class="menu">{kinds.map(([k, name, about]) => <button type="button" key={k} onClick={() => add(k)}><b>{name}</b><span>{about}</span></button>)}</div>
      <Field label="Or make one up">{dice.map(([name, type, idea]) => <button type="button" key={name} class="btn small" onClick={() => add(type, idea)}><Icon name="dice" size={16} />{name}</button>)}</Field>
      {!!old.length && (
        <Field label="Or use a pattern again">
          {old.map((p) => <button type="button" key={p.id} class="btn small" onClick={() => { placePattern(track, at, p.id); onClose(); }}>{p.name}</button>)}
        </Field>
      )}
    </Sheet>
  );
}

/** Shake up the whole song. The sheet stays open, so you can keep going until it's good. */
function Randomize({ onClose }: { onClose: () => void }) {
  const s = song.value;
  const has = (...types: string[]) => Object.values(s.patterns).some((p) => types.includes(p.type));
  const roll: [string, string, boolean, () => void][] = [
    ['Play every part another way', 'Same styles and chords, new variations', has('beat', 'follow', 'chords'), revary],
    ['Other chords', 'New chords in the same key. Followers move along.', has('chords'), rechord],
    ['Another key', 'Everything moves together', s.tracks.length > 0, () => { const by = 1 + Math.floor(Math.random() * 11); transposeSong(by > 6 ? by - 12 : by); }],
    ['Another player', 'Adds a part that isn’t there yet', true, addPlayer],
  ];
  return (
    <Sheet title="Randomize" onClose={onClose}>
      <div class="menu">{roll.map(([name, about, on, fn]) => <button type="button" key={name} disabled={!on} onClick={fn}><b>{name}</b><span>{about}</span></button>)}</div>
      <div class="row">
        <button type="button" class="btn small" onClick={togglePlay}><Icon name={playing.value ? 'pause' : 'play'} size={16} />{playing.value ? 'Pause' : 'Listen'}</button>
        <button type="button" class="btn small" disabled={!canUndo.value} onClick={undo}><Icon name="undo" size={16} />Undo</button>
      </div>
    </Sheet>
  );
}

function NewTrack({ onClose }: { onClose: () => void }) {
  const pick = (id: string) => { addTrack(id); onClose(); };
  return (
    <Sheet title="Add a track" onClose={onClose} wide>
      <Field label="Let the dice decide" hint="Adds drums or bass if the song has none, otherwise a new part that follows your chords."><button type="button" class="btn small main" onClick={() => { addPlayer(); onClose(); }}><Icon name="dice" size={16} />Add a player</button></Field>
      <Field label="Drums">{KITS.map((k) => <button type="button" key={k} class="btn small" onClick={() => pick(k)}>{instrumentLabel(k)}</button>)}</Field>
      {INSTRUMENTS.map((g) => <Field key={g.group} label={g.group}>{g.ids.map((i) => <button type="button" key={i} class="btn small" onClick={() => pick(i)}>{instrumentLabel(i)}</button>)}</Field>)}
    </Sheet>
  );
}

function TrackSettings({ id, onClose }: { id: string; onClose: () => void }) {
  const i = song.value.tracks.findIndex((t) => t.id === id);
  const t = song.value.tracks[i];
  const set = (patch: Partial<Track>, key = '') => edit((s) => Object.assign(s.tracks[i], patch), key);
  const move = (d: number) => edit((s) => { const [x] = s.tracks.splice(i, 1); s.tracks.splice(i + d, 0, x); });
  return (
    <Sheet title={t.name} onClose={onClose}>
      <Field label="Name"><TextInput label="Track name" value={t.name} onCommit={(name) => set({ name })} /></Field>
      {t.kind === 'pitched' && (
        <Field label="Sound">
          <Select label="Sound" value={t.instrument} options={INSTRUMENTS.map((g) => ({ group: g.group, items: g.ids.map((x) => [x, instrumentLabel(x)] as [string, string]) }))}
            onChange={(v) => { set({ instrument: v }); preview(v, isBass(v) ? [40] : [60, 64, 67], 0.8, 0, t.fx); }} />
        </Field>
      )}
      {t.kind === 'drums' && <Field label="Sound"><Select label="Sound" value={t.instrument} options={KITS.map((k) => [k, instrumentLabel(k)] as [string, string])} onChange={(v) => { set({ instrument: v }); preview(v, [36, 38], 0.5, 0.25, t.fx); }} /></Field>}
      <Field label="Volume"><input type="range" min={0} max={1} step={0.01} aria-label="Volume" value={t.volume} onInput={(e) => set({ volume: +e.currentTarget.value }, `vol${id}`)} onChange={endGesture} /></Field>
      <Field label="Left or right"><input type="range" min={-1} max={1} step={0.05} aria-label="Left or right" value={t.pan ?? 0} onInput={(e) => set({ pan: +e.currentTarget.value }, `pan${id}`)} onChange={endGesture} />
        {t.pan != null && <button type="button" class="btn small quiet" onClick={() => edit((s) => { delete s.tracks[i].pan; })}>Automatic</button>}</Field>
      <Effects id={id} />
      <Field label="Color"><div class="swatches">{TRACK_COLORS.map((x, k) => <button type="button" key={x} aria-label={`Color ${k + 1}`} aria-pressed={k === t.color} class={k === t.color ? 'on' : ''} style={{ '--tc': x }} onClick={() => set({ color: k })} />)}</div></Field>
      <div class="row">
        <button type="button" class="btn small" disabled={i === 0} onClick={() => move(-1)}>Move up</button>
        <button type="button" class="btn small" disabled={i === song.value.tracks.length - 1} onClick={() => move(1)}>Move down</button>
        <button type="button" class="btn small quiet bad" onClick={() => { onClose(); deleteTrack(id); }}>Delete track</button>
      </div>
    </Sheet>
  );
}

function SongSettings({ onClose }: { onClose: () => void }) {
  const s = song.value;
  const [audio, setAudio] = useState(false);
  if (audio) return <SaveAudio s={s} onClose={onClose} />;
  return (
    <Sheet title="Song settings" onClose={onClose}>
      <p class="hint">Key, meter and tempo of one part: tap that part in the strip above the timeline.</p>
      <Field label="Tempo of the whole song" hint={s.tempos.length > 1 ? 'This song changes tempo. Changing this scales all of it.' : undefined}>
        <Stepper label="Tempo" min={20} max={320} value={Math.round(s.tempos[0].bpm)} onChange={(v) => edit((d) => { const f = v / d.tempos[0].bpm; for (const t of d.tempos) t.bpm = Math.round(t.bpm * f * 100) / 100; }, 'tempo')} />
      </Field>
      <Field label="Move the whole song" hint="Every note, chord and key.">
        <button type="button" class="btn small" onClick={() => transposeSong(-1)}>Down a half step</button>
        <button type="button" class="btn small" onClick={() => transposeSong(1)}>Up a half step</button>
      </Field>
      <Field label="Swing"><input type="range" min={0} max={0.5} step={0.01} aria-label="Swing" value={s.swing} onInput={(e) => { const v = +e.currentTarget.value; edit((d) => { d.swing = v; }, 'swing'); }} onChange={endGesture} /></Field>
      <Field label="Length in bars" hint="The song grows by itself when a pattern goes past the end."><Stepper label="Length in bars" min={1} max={2000} value={s.bars} onChange={(v) => edit((d) => { d.bars = Math.round(v); }, 'bars')} /></Field>
      <div class="row"><button type="button" class="btn small" onClick={() => exportSong(song.value)}>Save as a file</button><button type="button" class="btn small" onClick={() => setAudio(true)}>Save as audio (WAV)</button></div>
    </Sheet>
  );
}
