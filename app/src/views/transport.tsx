// The transport bar: the same in Arrange, Edit and Play.
import { useState } from 'preact/hooks';
import { Icon, IconButton, Seg, Sheet, Stepper, Toggle, Field } from '../ui/bits';
import { song, compiled, tick, playing, togglePlay, skip, step, STEPS, seekTick, loop, toggleLoop, setLoopEdge, speed, setSpeed, clickOn, countIn, nowBar, toolPanel, waiting, ramp, gaps, type Step } from '../state';
import { keyFor, prettyKey } from '../keys';
import { Practice } from './practice';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Where() {
  const b = nowBar.value;
  const c = compiled.value;
  const unit = (480 * 4) / b.meter.den;
  const beat = Math.min(b.meter.num, Math.floor((tick.value - b.tick) / unit) + 1);
  return (
    <div class="where num">
      <b>{b.index + 1}.{beat}</b>
      <span>{waiting.value ? 'Loading sounds…' : <>{clock(c.tickToSec(tick.value) / speed.value)} / {clock(c.lengthSec / speed.value)}</>}</span>
    </div>
  );
}

function Scrub() {
  const c = compiled.value;
  const l = loop.value;
  const go = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    seekTick(((e.clientX - r.left) / r.width) * c.length);
  };
  const pct = (t: number) => `${(100 * t) / c.length}%`;
  return (
    <div class="scrub" role="slider" aria-label="Position in the song" aria-valuemin={1} aria-valuemax={c.bars.length} aria-valuenow={nowBar.value.index + 1}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e); }} onPointerMove={(e) => { if (e.buttons) go(e); }}>
      {l && <u style={{ left: pct(l.a), width: pct(l.b - l.a) }} />}
      <i style={{ width: pct(tick.value) }} />
      {c.sections.map((s) => s.bar > 0 && <s key={s.bar} style={{ left: pct(s.tick) }} />)}
    </div>
  );
}

export function Transport() {
  const [open, setOpen] = useState(false);
  const l = loop.value;
  const bars = compiled.value.bars;
  const barNo = (t: number) => bars.findIndex((b) => b.tick + b.len > t) + 1 || bars.length;
  return (
    <>
      <Scrub />
      <div class="transport">
        <div class="main-row">
          <Where />
          <button type="button" class="skip-btn" aria-label={`Back: ${STEPS[step.value]}`} title={`Back (${prettyKey(keyFor('back'))})`} onClick={() => skip(-1)}><Icon name="back" size={26} /></button>
          <button type="button" class="play-btn" aria-label={playing.value ? 'Pause' : 'Play'} onClick={togglePlay}><Icon name={playing.value ? 'pause' : 'play'} size={28} /></button>
          <button type="button" class="skip-btn" aria-label={`Forward: ${STEPS[step.value]}`} title={`Forward (${prettyKey(keyFor('fwd'))})`} onClick={() => skip(1)}><Icon name="fwd" size={26} /></button>
          <select aria-label="Skip size" value={step.value} onChange={(e) => { step.value = e.currentTarget.value as Step; e.currentTarget.blur(); }}>
            {Object.entries(STEPS).map(([k, v]) => <option key={k} value={k} selected={k === step.value}>{v}</option>)}
          </select>
        </div>
        <span class="spacer" />
        <div class="main-row">
          <IconButton icon="loop" label={l ? 'Stop looping' : 'Loop this section'} on={!!l} onClick={toggleLoop} />
          <IconButton icon="click" label="Click" on={clickOn.value} onClick={() => (clickOn.value = !clickOn.value)} />
          <button type="button" class="btn small quiet num" onClick={() => setOpen(true)} aria-label="Speed and practice settings">{Math.round(speed.value * 100)}%{ramp.value ? ' rising' : ''}{gaps.value ? ' · gaps' : ''}{l ? ` · ${barNo(l.a)}–${barNo(l.b - 1)}` : ''}</button>
        </div>
      </div>
      {open && (
        <Sheet title="Speed and practice" onClose={() => setOpen(false)}>
          <Field label="Speed" hint={`${Math.round((song.value.tempos.findLast((t) => t.at <= tick.value) ?? song.value.tempos[0]).bpm * speed.value)} beats per minute here. The pitch stays the same.`}>
            <input type="range" min={20} max={200} step={5} aria-label="Speed" value={speed.value * 100} onInput={(e) => setSpeed(+e.currentTarget.value / 100)} />
            <Stepper label="Speed" min={20} max={200} by={5} value={Math.round(speed.value * 100)} onChange={(v) => setSpeed(v / 100)} format={(v) => `${v}%`} />
            <button type="button" class="btn small" onClick={() => setSpeed(1)}>Reset</button>
          </Field>
          <Field label={l ? `Looping bars ${barNo(l.a)} to ${barNo(l.b - 1)}` : 'Loop'} hint="In Arrange you can also drag along the ruler.">
            <button type="button" class="btn small" onClick={() => setLoopEdge('a')}>Start here</button>
            <button type="button" class="btn small" onClick={() => setLoopEdge('b')}>End here</button>
            <button type="button" class="btn small" onClick={() => (loop.value = { a: 0, b: compiled.value.length })}>Whole song</button>
            {l && <button type="button" class="btn small quiet" onClick={toggleLoop}>Clear</button>}
          </Field>
          <Practice />
          <Field label="Before and during playback">
            <Toggle on={countIn.value} onChange={(v) => (countIn.value = v)}>Count in one bar</Toggle>
            <Toggle on={clickOn.value} onChange={(v) => (clickOn.value = v)}>Click</Toggle>
            <button type="button" class="btn small quiet" onClick={() => { setOpen(false); toolPanel.value = 'metronome'; }}>Click sounds and polyrhythms</button>
          </Field>
          <Field label="Skip size">
            <Seg label="Skip size" value={step.value} options={Object.entries(STEPS) as [Step, string][]} onChange={(v) => (step.value = v)} />
          </Field>
        </Sheet>
      )}
    </>
  );
}
