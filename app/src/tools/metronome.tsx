// Metronome: any meter, plus polyrhythm and polymeter layers. Inside a song, the same layers
// become the song's click.
import { useEffect, useRef, useState } from 'preact/hooks';
import { signal, effect } from '@preact/signals';
import { Dice, Field, Icon, IconButton, Seg, Select, Stepper, Toggle } from '../ui/bits';
import { MeterInput } from '../views/pattern';
import { ink, FONT } from '../ui/surface';
import { barHits, accentsOf, playTick, TONES, type Layer, type Tone } from '../metro';
import { audioCtx, output, steadyTimer } from '../audio';
import { pref, layers, song, nowBar, tick, playing, togglePlay, clickOn, theme } from '../state';
import { pick as pickOne } from '../harmony';
import { meter, newId, TRACK_COLORS, type Meter } from '../model';

const bpm = pref('metroBpm', 100);
const sig = pref<Meter>('metroMeter', meter(4, 4));
const count = pref<'quarter' | 'pulse'>('metroCount', 'quarter'); // what the BPM number counts
const mutes = pref<number[]>('metroMutes', []);
const trainer = pref('metroTrainer', { on: false, by: 5, every: 4, max: 160 });

const running = signal(false);
/** What the dial shows: position in the bar (0–1) and pulses played before it. */
const dial = signal({ frac: 0, pulse: 0 });

let stopTimer: (() => void) | null = null;
let phase = 0;
let pulse = 0;
let bar = 0;
let cursor = 0; // audio time scheduled so far
let marks: { time: number; frac: number; pulse: number; rate: number }[] = [];

const barSeconds = () => (count.value === 'pulse' ? (60 / bpm.value) * sig.value.num : (60 / bpm.value) * ((sig.value.num * 4) / sig.value.den));

/** Works in bar phase, so tempo and layers can change mid-bar without a hiccup. */
function pump() {
  const until = audioCtx().currentTime + 0.14;
  while (cursor < until) {
    const len = barSeconds();
    marks.push({ time: cursor, frac: phase, pulse, rate: 1 / len });
    if (marks.length > 24) marks.shift();
    const next = Math.min(1, phase + (until - cursor) / len);
    for (const h of barHits(sig.value, pulse, layers.value, mutes.value))
      if (h.frac >= phase - 1e-9 && h.frac < next - 1e-9) {
        const l = layers.value[h.layer];
        playTick(l.tone, h.accent, l.volume, cursor + (h.frac - phase) * len, output());
      }
    cursor += (next - phase) * len;
    phase = next;
    if (phase >= 1 - 1e-9) {
      phase = 0;
      pulse += sig.value.num;
      bar++;
      const t = trainer.value;
      if (t.on && bar % t.every === 0 && bpm.value < t.max) bpm.value = Math.min(t.max, bpm.value + t.by);
    } else break;
  }
}
export function stopMetronome() {
  stopTimer?.();
  stopTimer = null;
  running.value = false;
  dial.value = { frac: 0, pulse: 0 };
}
function start() {
  if (playing.value) togglePlay();
  phase = pulse = bar = 0;
  marks = [];
  cursor = audioCtx().currentTime + 0.08;
  running.value = true;
  stopTimer = steadyTimer(25, pump);
  pump();
}
window.addEventListener('song-plays', stopMetronome);
const follow = () => {
  if (running.value) {
    const now = audioCtx().currentTime - (audioCtx().outputLatency || 0);
    const m = marks.findLast((x) => x.time <= now);
    if (m) dial.value = { frac: Math.min(0.9999, m.frac + (now - m.time) * m.rate), pulse: m.pulse };
  }
  requestAnimationFrame(follow);
};
requestAnimationFrame(follow);

let taps: number[] = [];
function tap() {
  const now = performance.now();
  if (now - (taps[taps.length - 1] ?? 0) > 2000) taps = [];
  taps.push(now);
  if (taps.length > 6) taps.shift();
  if (taps.length > 1) bpm.value = Math.max(20, Math.min(400, Math.round(60000 / ((now - taps[0]) / (taps.length - 1)))));
}

/** Another meter with one layer across it. The tempo stays. */
function challenge() {
  const [num, den] = pickOne([[4, 4], [3, 4], [5, 4], [7, 4], [6, 8], [7, 8], [9, 8], [11, 8], [13, 8], [15, 16], [22, 8]].filter(([n, d]) => n !== sig.value.num || d !== sig.value.den));
  const poly = num <= 7 && Math.random() < 0.6;
  const n = pickOne((poly ? [2, 3, 4, 5, 7] : [3, 4, 5, 7]).filter((x) => x !== num && num % x));
  mutes.value = [];
  sig.value = meter(num, den);
  layers.value = [...layers.value.filter((l) => l.kind === 'main'), { id: newId(), kind: poly ? 'poly' : 'meter', n, tone: pickOne(['wood', 'bell', 'low'] as Tone[]), volume: 0.7, on: true }];
}

export function Metronome({ inSong }: { inSong?: boolean }) {
  const [withSong, setWithSong] = useState(!!inSong);
  const synced = inSong && withSong;
  const m = synced ? nowBar.value.meter : sig.value;
  const acc = accentsOf(m);
  const starts = new Set(acc.flatMap((a, i) => (a && i ? [i] : [])));
  const t = trainer.value;
  return (
    <div class="stack">
      {inSong && <Seg label="Metronome mode" value={withSong ? 'song' : 'own'} options={[['song', 'With the song'], ['own', 'On its own']]} onChange={(v) => { setWithSong(v === 'song'); stopMetronome(); }} />}
      <div class="metro-top">
        <Dial m={m} synced={!!synced} />
        {synced ? (
          <>
            <Toggle on={clickOn.value} onChange={(v) => (clickOn.value = v)}>Click along with the song</Toggle>
            <p class="hint">{m.num}/{m.den} at {Math.round((song.value.tempos.findLast((x) => x.at <= nowBar.value.tick) ?? song.value.tempos[0]).bpm)} bpm, from the song. Layers you add below play on top.</p>
          </>
        ) : (
          <>
            <div class="bpm">
              <IconButton icon="minus" label="Slower" onClick={() => (bpm.value = Math.max(20, bpm.value - 1))} />
              <input type="number" inputMode="numeric" aria-label="Tempo" min={20} max={400} value={bpm.value} onChange={(e) => { const v = Math.round(+e.currentTarget.value); if (v >= 20 && v <= 400) bpm.value = v; else e.currentTarget.value = String(bpm.value); }} />
              <IconButton icon="plus" label="Faster" onClick={() => (bpm.value = Math.min(400, bpm.value + 1))} />
            </div>
            <input type="range" min={20} max={300} aria-label="Tempo" value={bpm.value} onInput={(e) => (bpm.value = +e.currentTarget.value)} />
            <div class="row">
              <button type="button" class="btn main" style={{ minWidth: '120px' }} onClick={() => (running.value ? stopMetronome() : start())}><Icon name={running.value ? 'pause' : 'play'} />{running.value ? 'Stop' : 'Start'}</button>
              <button type="button" class="btn" onPointerDown={tap} onKeyDown={(e) => e.key === 'Enter' && tap()}>Tap tempo</button>
              <Dice label="A rhythm to figure out: new meter and layer" onClick={challenge} />
            </div>
          </>
        )}
      </div>
      {!synced && (
        <>
          <Field label="Meter">
            <MeterInput num={m.num} den={m.den} groups={m.groups} onChange={(x) => { mutes.value = []; sig.value = x; }} />
          </Field>
          {m.den !== 4 && <Field label="Tempo counts"><Seg label="Tempo counts" value={count.value} options={[['quarter', 'Quarter notes'], ['pulse', `1/${m.den} notes`]]} onChange={(v) => (count.value = v)} /></Field>}
          <Field label="Beats" hint="Tap a beat to silence it.">
            <div class="beats">
              {acc.map((a, i) => (
                <>
                  {starts.has(i) && m.den > 4 && <span class="gap" />}
                  <button type="button" key={i} class={`${a === 2 ? 'd' : a ? 'g' : ''} ${mutes.value.includes(i) ? 'off' : ''}`} aria-pressed={!mutes.value.includes(i)} aria-label={`Beat ${i + 1}`} onClick={() => (mutes.value = mutes.value.includes(i) ? mutes.value.filter((x) => x !== i) : [...mutes.value, i])}>{i + 1}</button>
                </>
              ))}
            </div>
          </Field>
        </>
      )}
      <Layers m={m} />
      {!synced && (
        <Field label="Speed trainer" hint={t.on ? `Goes up ${t.by} bpm every ${t.every} bars until ${t.max}.` : undefined}>
          <Toggle on={t.on} onChange={(on) => (trainer.value = { ...t, on })}>Speed up as I play</Toggle>
          {t.on && (
            <>
              <Stepper label="Increase by" min={1} max={30} value={t.by} onChange={(by) => (trainer.value = { ...t, by })} format={(v) => `+${v}`} />
              <Stepper label="Every how many bars" min={1} max={64} value={t.every} onChange={(every) => (trainer.value = { ...t, every })} format={(v) => `${v} bars`} />
              <Stepper label="Up to" min={30} max={400} by={5} value={t.max} onChange={(max) => (trainer.value = { ...t, max })} format={(v) => `max ${v}`} />
            </>
          )}
        </Field>
      )}
    </div>
  );
}

const layerColor = (i: number) => TRACK_COLORS[[1, 2, 0, 3, 4, 5, 6][i % 7]];

function Layers({ m }: { m: Meter }) {
  const set = (i: number, patch: Partial<Layer>) => (layers.value = layers.value.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const add = (kind: Layer['kind'], n: number) => (layers.value = [...layers.value, { id: newId(), kind, n, tone: (['wood', 'bell', 'low', 'hat'] as Tone[])[(layers.value.length - 1) % 4], volume: 0.7, on: true }]);
  return (
    <div class="stack" style={{ gap: '10px' }}>
      {layers.value.map((l, i) => (
        <div class="layer" key={l.id} style={{ '--tc': layerColor(i) }}>
          <div class="row">
            <b>{l.kind === 'main' ? 'Beat' : l.kind === 'poly' ? `Polyrhythm ${l.n}:${m.num}` : `Polymeter ${l.n} over ${m.num}`}</b>
            <div class="row">
              <Toggle on={l.on} onChange={(on) => set(i, { on })}>{l.on ? 'On' : 'Off'}</Toggle>
              {l.kind !== 'main' && <IconButton icon="trash" label="Remove layer" onClick={() => (layers.value = layers.value.filter((_, k) => k !== i))} />}
            </div>
          </div>
          {l.kind !== 'main' && <p class="hint">{l.kind === 'poly' ? `${l.n} even hits in every bar` : `The same pulse, accented every ${l.n}`}</p>}
          <div class="row">
            {l.kind !== 'main' && <Stepper label={l.kind === 'poly' ? 'Hits per bar' : 'Cycle length'} min={2} max={32} value={l.n} onChange={(n) => set(i, { n: Math.round(n) })} />}
            <Select label="Sound" value={l.tone} options={Object.entries(TONES)} onChange={(v) => { set(i, { tone: v as Tone }); playTick(v as Tone, 2, l.volume, audioCtx().currentTime + 0.02, output()); }} />
            <input type="range" class="grow" min={0} max={1} step={0.05} aria-label="Layer volume" value={l.volume} onInput={(e) => set(i, { volume: +e.currentTarget.value })} style={{ minWidth: '80px' }} />
          </div>
        </div>
      ))}
      <div class="row">
        <button type="button" class="btn small" onClick={() => add('poly', m.num === 3 ? 4 : 3)}><Icon name="plus" size={16} />Polyrhythm</button>
        <button type="button" class="btn small" onClick={() => add('meter', m.num === 5 ? 4 : 5)}><Icon name="plus" size={16} />Polymeter</button>
      </div>
    </div>
  );
}

/** One ring per layer. A polyrhythm draws its shape; a polymeter ring turns at its own rate. */
function Dial({ m, synced }: { m: Meter; synced: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const draw = () => {
      const w = cv.clientWidth;
      if (!w) return;
      const dpr = Math.min(3, devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr)) cv.width = cv.height = Math.round(w * dpr);
      const g = cv.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, w);
      const k = ink();
      const b = synced ? nowBar.value : null;
      const live = synced ? playing.value : running.value;
      const pos = b ? { frac: Math.max(0, Math.min(0.9999, (tick.value - b.tick) / b.len)), pulse: b.pulse } : dial.value;
      const mid = w / 2;
      const outer = w / 2 - 20;
      const list = layers.value;
      const gap = Math.min(34, (outer - 40) / Math.max(1, list.length));
      list.forEach((l, i) => {
        const r = outer - i * gap;
        const col = layerColor(i);
        const n = l.kind === 'main' ? m.num : l.n;
        const pt = (f: number, rr = r) => [mid + Math.sin(f * 2 * Math.PI) * rr, mid - Math.cos(f * 2 * Math.PI) * rr] as const;
        const at = l.kind === 'meter' ? ((pos.pulse + pos.frac * m.num) % n) / n : pos.frac;
        g.globalAlpha = l.on ? 1 : 0.25;
        g.strokeStyle = k.line;
        g.lineWidth = 2;
        g.beginPath(); g.arc(mid, mid, r, 0, 7); g.stroke();
        if (l.kind === 'poly' && n > 2) {
          g.strokeStyle = col;
          g.globalAlpha *= 0.5;
          g.beginPath();
          for (let j = 0; j <= n; j++) g[j ? 'lineTo' : 'moveTo'](...pt(j / n));
          g.stroke();
          g.globalAlpha = l.on ? 1 : 0.25;
        }
        const acc = l.kind === 'main' ? accentsOf(m) : null;
        for (let j = 0; j < n; j++) {
          const f = j / n;
          const since = (at - f + 1) % 1;
          const secs = since * (l.kind === 'meter' ? n / m.num : 1) * (b ? 2 : barSeconds());
          const pop = live && secs < 0.22 ? 1 - secs / 0.22 : 0;
          const silent = l.kind === 'main' && !synced && mutes.value.includes(j);
          const size = (acc ? [3, 5.5, 8][acc[j]] : j ? 4.5 : 7) * (n > 24 ? 0.8 : 1);
          const [x, y] = pt(f);
          g.fillStyle = silent ? k.line : acc && !acc[j] && !pop ? k.dim : col;
          if (pop && !silent) { g.globalAlpha = 0.3 * pop; g.beginPath(); g.arc(x, y, size + 13 * pop, 0, 7); g.fill(); g.globalAlpha = l.on ? 1 : 0.25; }
          g.beginPath(); g.arc(x, y, size + pop * 2.5, 0, 7); g.fill();
        }
        if (live) {
          const [x, y] = pt(at);
          g.strokeStyle = k.text; g.lineWidth = 2.5;
          g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke();
        }
        g.globalAlpha = 1;
      });
      g.fillStyle = k.text;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const room = outer - (list.length - 1) * gap;
      if (room > 42) {
        g.font = `650 ${Math.min(52, room * 0.5)}px ${FONT}`;
        g.fillText(live ? String(Math.floor(pos.frac * m.num) + 1) : `${m.num}/${m.den}`, mid, mid);
      }
    };
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    const stop = effect(() => { theme.value; dial.value; layers.value; mutes.value; draw(); });
    return () => { ro.disconnect(); stop(); };
  }, [m, synced]);
  return <canvas ref={ref} class="metro-dial" role="img" aria-label={`${m.num}/${m.den}, grouped ${m.groups.join('+')}`} />;
}
