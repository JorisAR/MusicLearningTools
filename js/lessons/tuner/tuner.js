// Tuner & Metronome.
// Tuner: microphone → YIN pitch detection → note + cents (chromatic, guitar strings, or sax written pitch).
// Metronome: any meter/grouping, subdivisions, tap tempo, and a "speed trainer" that ramps the tempo.

import { html, render, useState, useEffect, useRef } from '../../vendor/preact-htm.js';
import { loadCss } from '../../ui/dom.js';
import { getAudio } from '../../lib/audio.js';
import { detectPitch, freqToMidi, midiToFreq } from '../../lib/pitch.js';
import { SHARP_NAMES, FLAT_NAMES, mod12, pretty } from '../../lib/theory.js';
import { SAXES, toWritten } from '../../lib/sax.js';
import { makeMeter, parseGroups, groupStarts, unitTicks, barTicks, PPQ } from '../../song/model.js';
import { Seg, Toggle, Select, Stepper, Field } from '../../ui/preact-controls.js';

loadCss(new URL('./tuner.css', import.meta.url));

const GUITAR = [
  { name: 'E', midi: 40 },
  { name: 'A', midi: 45 },
  { name: 'D', midi: 50 },
  { name: 'G', midi: 55 },
  { name: 'B', midi: 59 },
  { name: 'e', midi: 64 },
];

export default {
  mount(root) {
    const stop = [];
    render(html`<${App} onCleanup=${(fn) => stop.push(fn)} />`, root);
    return () => {
      stop.forEach((fn) => fn());
      render(null, root);
    };
  },
};

function App({ onCleanup }) {
  return html`<div class="tuner-page">
    <${Tuner} onCleanup=${onCleanup} />
    <${Metronome} onCleanup=${onCleanup} />
  </div>`;
}

// --- tuner ---------------------------------------------------------------------------

function Tuner({ onCleanup }) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('chromatic'); // chromatic | guitar | sax
  const [sax, setSax] = useState('alto');
  const [a4, setA4] = useState(440);
  const [reading, setReading] = useState(null); // { freq, midi }
  const live = useRef({ a4, stream: null, timer: 0, history: [] });
  live.current.a4 = a4;

  const stopMic = () => {
    clearInterval(live.current.timer);
    live.current.stream?.getTracks().forEach((t) => t.stop());
    live.current.stream = null;
    setRunning(false);
  };
  useEffect(() => {
    onCleanup(stopMic);
    return stopMic;
  }, []);

  async function start() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const { ctx } = getAudio();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      src.connect(analyser); // not connected to the speakers
      const buf = new Float32Array(analyser.fftSize);
      live.current.stream = stream;
      live.current.history = [];
      live.current.timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const r = detectPitch(buf, ctx.sampleRate, { minFreq: 55, maxFreq: 1500 });
        const h = live.current.history;
        if (!r || r.clarity < 0.8) {
          if (h.length) h.shift();
          if (!h.length) setReading(null);
          return;
        }
        h.push(r.freq);
        if (h.length > 5) h.shift();
        const freq = [...h].sort((x, y) => x - y)[Math.floor(h.length / 2)]; // median: steady needle
        setReading({ freq, midi: freqToMidi(freq, live.current.a4) });
      }, 50);
      setRunning(true);
    } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in the browser to use the tuner.' : `Couldn’t start the microphone (${err?.message || err}).`);
    }
  }

  // What to show: nearest note (chromatic/sax) or nearest guitar string.
  let target = null;
  let cents = 0;
  if (reading) {
    if (mode === 'guitar') {
      target = GUITAR.reduce((best, s) => (Math.abs(s.midi - reading.midi) < Math.abs(best.midi - reading.midi) ? s : best));
      cents = (reading.midi - target.midi) * 100;
    } else {
      const m = Math.round(reading.midi);
      target = { midi: m };
      cents = (reading.midi - m) * 100;
    }
  }
  const inTune = reading && Math.abs(cents) < 5;
  const clamped = Math.max(-50, Math.min(50, cents));
  const name = (m) => pretty((mode === 'sax' ? FLAT_NAMES : SHARP_NAMES)[mod12(m)]);
  const shown = target ? (mode === 'sax' ? toWritten(target.midi, sax) : target.midi) : null;

  return html`<section class="panel tuner">
    <div class="tuner-head">
      <h2>Tuner</h2>
      <${Seg}
        value=${mode}
        options=${[
          { value: 'chromatic', label: 'Chromatic' },
          { value: 'guitar', label: 'Guitar' },
          { value: 'sax', label: 'Sax' },
        ]}
        onChange=${setMode}
      />
      ${mode === 'sax' && html`<${Select} title="Saxophone" value=${sax} options=${Object.entries(SAXES).map(([value, s]) => ({ value, label: s.label }))} onChange=${setSax} />`}
      <${Stepper} label="A4" value=${a4} min=${415} max=${466} format=${(v) => `${v} Hz`} onChange=${setA4} />
    </div>

    <div class=${`tuner-display${inTune ? ' in-tune' : ''}${reading ? '' : ' idle'}`}>
      <svg class="gauge" viewBox="0 0 300 170" aria-hidden="true">
        <path class="gauge-arc" d="M 30 150 A 120 120 0 0 1 270 150" />
        ${[-50, -25, 0, 25, 50].map((c) => {
          const a = (c / 50) * (Math.PI / 2.4);
          return html`<line class=${`gauge-tick${c === 0 ? ' zero' : ''}`} x1=${150 + Math.sin(a) * 108} y1=${150 - Math.cos(a) * 108} x2=${150 + Math.sin(a) * 124} y2=${150 - Math.cos(a) * 124} />`;
        })}
        <line class="gauge-needle" x1="150" y1="150" x2="150" y2="42" style=${{ transform: `rotate(${(clamped / 50) * (180 / 2.4)}deg)` }} />
        <circle class="gauge-hub" cx="150" cy="150" r="7" />
      </svg>
      <div class="tuner-note">
        ${shown != null ? html`<span class="tn-name">${name(shown)}<small>${Math.floor(shown / 12) - 1}</small></span>` : html`<span class="tn-name muted">–</span>`}
        <span class="tn-cents">${reading ? `${cents > 0 ? '+' : ''}${cents.toFixed(0)} cents · ${reading.freq.toFixed(1)} Hz` : running ? 'Play a note…' : 'Microphone off'}</span>
        ${mode === 'sax' && target && html`<span class="muted small">concert ${name(target.midi)}${Math.floor(target.midi / 12) - 1}</span>`}
      </div>
    </div>

    ${mode === 'guitar' &&
    html`<div class="string-row">
      ${GUITAR.map(
        (s) => html`<span class=${`string-chip${target?.midi === s.midi ? ' active' : ''}${target?.midi === s.midi && inTune ? ' ok' : ''}`}>
          ${s.name}<small>${midiToFreq(s.midi, a4).toFixed(1)}</small>
        </span>`,
      )}
    </div>`}

    <div class="tuner-actions">
      ${running
        ? html`<button class="btn" type="button" onClick=${stopMic}>■ Stop microphone</button>`
        : html`<button class="btn btn-primary" type="button" onClick=${start}>🎤 Start tuner</button>`}
      <span class="muted small">Audio stays on this device: it's analysed in the browser and never recorded or uploaded.</span>
    </div>
    ${error && html`<p class="tuner-error">${error}</p>`}
  </section>`;
}

// --- metronome ------------------------------------------------------------------------

function Metronome({ onCleanup }) {
  const [bpm, setBpm] = useState(100);
  const [num, setNum] = useState(4);
  const [den, setDen] = useState(4);
  const [groupsText, setGroupsText] = useState('');
  const [sub, setSub] = useState('1'); // 1 | 2 | 3 | 4 subdivisions per beat unit
  const [accent, setAccent] = useState(true);
  const [trainer, setTrainer] = useState(false);
  const [step, setStep] = useState(4); // +bpm
  const [every, setEvery] = useState(4); // bars
  const [target, setTarget] = useState(160);
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState(-1);
  const [shownBpm, setShownBpm] = useState(null);
  const taps = useRef([]);
  const live = useRef({});
  const meter = makeMeter(num, den, parseGroups(groupsText, num) ?? undefined);
  live.current = { ...live.current, bpm, meter, sub: +sub, accent, trainer, step, every, target };

  const stopIt = () => {
    clearInterval(live.current.timer);
    live.current.timer = 0;
    setPlaying(false);
    setBeat(-1);
    setShownBpm(null);
  };
  useEffect(() => {
    onCleanup(stopIt);
    return stopIt;
  }, []);

  function start() {
    const { ctx, master } = getAudio();
    if (ctx.state === 'suspended') ctx.resume();
    const out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(master);
    const L = live.current;
    L.nextTime = ctx.currentTime + 0.08;
    L.tick = 0; // position within the bar, in subdivision steps
    L.bar = 0;
    L.curBpm = L.bpm;
    const visual = [];
    L.timer = setInterval(() => {
      const S = live.current;
      const m = S.meter;
      const unit = unitTicks(m.den);
      const stepTicks = unit / S.sub;
      const stepsPerBar = barTicks(m) / stepTicks;
      const starts = groupStarts(m);
      while (S.nextTime < ctx.currentTime + 0.12) {
        const t = S.tick * stepTicks;
        const onBeat = t % unit === 0;
        const level = !onBeat ? 'sub' : t === 0 && S.accent ? 'bar' : starts.includes(t) && S.accent ? 'group' : 'beat';
        click(ctx, out, S.nextTime, level);
        if (onBeat) visual.push({ time: S.nextTime, beat: t / unit, bpm: S.curBpm });
        const secPerTick = 60 / S.curBpm / PPQ;
        S.nextTime += stepTicks * secPerTick;
        S.tick++;
        if (S.tick >= stepsPerBar) {
          S.tick = 0;
          S.bar++;
          if (S.trainer && S.bar % S.every === 0) S.curBpm = Math.min(S.target, S.curBpm + S.step);
        }
      }
      while (visual.length && visual[0].time <= ctx.currentTime) {
        const v = visual.shift();
        setBeat(v.beat);
        setShownBpm(Math.round(v.bpm));
      }
    }, 20);
    setPlaying(true);
  }

  const tap = () => {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 2500), now];
    if (taps.current.length >= 2) {
      const gaps = taps.current.slice(1).map((t, i) => t - taps.current[i]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      setBpm(Math.max(30, Math.min(300, Math.round(60000 / avg))));
    }
  };

  const beats = Array.from({ length: num }, (_, i) => i);
  const starts = groupStarts(meter).map((t) => t / unitTicks(den));
  return html`<section class="panel metronome">
    <div class="tuner-head">
      <h2>Metronome</h2>
      <span class="metro-bpm">${shownBpm ?? bpm}<small> bpm</small></span>
    </div>
    <div class="metro-beats" style=${{ '--n': num }}>
      ${beats.map((i) => html`<span class=${`metro-dot${starts.includes(i) ? ' group' : ''}${i === 0 ? ' first' : ''}${beat === i ? ' on' : ''}`}></span>`)}
    </div>
    <input class="metro-slider" type="range" min="30" max="300" value=${bpm} onInput=${(e) => setBpm(+e.target.value)} aria-label="Tempo" />
    <div class="metro-controls">
      <${Stepper} label="Tempo" value=${bpm} min=${30} max=${300} onChange=${setBpm} />
      <${Field} label="Meter">
        <div class="inline">
          <input class="num" type="number" min="1" max="32" value=${num} onChange=${(e) => setNum(Math.max(1, Math.min(32, +e.target.value || 4)))} aria-label="Beats per bar" />
          <span>/</span>
          <select class="select" value=${String(den)} onChange=${(e) => setDen(+e.target.value)} aria-label="Beat unit">
            ${[2, 4, 8, 16].map((d) => html`<option value=${String(d)}>${d}</option>`)}
          </select>
          <input class="groups" placeholder=${meter.groups.join('+')} value=${groupsText} onInput=${(e) => setGroupsText(e.target.value)} aria-label="Grouping" title="Grouping, e.g. 2+2+3" />
        </div>
      <//>
      <${Select}
        label="Subdivide"
        value=${sub}
        options=${[
          { value: '1', label: 'Beats only' },
          { value: '2', label: 'Eighths' },
          { value: '3', label: 'Triplets' },
          { value: '4', label: 'Sixteenths' },
        ]}
        onChange=${setSub}
      />
      <${Toggle} label="Accents" value=${accent} onChange=${setAccent} />
    </div>
    <div class="metro-controls">
      <${Toggle} label="Speed trainer" value=${trainer} onChange=${setTrainer} title="Raise the tempo automatically while you play" />
      ${trainer &&
      html`<span class="trainer">
        +<${Stepper} value=${step} min=${1} max=${20} onChange=${setStep} /> bpm every
        <${Stepper} value=${every} min=${1} max=${32} onChange=${setEvery} /> bars, up to
        <${Stepper} value=${target} min=${40} max=${300} step=${5} onChange=${setTarget} />
      </span>`}
    </div>
    <div class="tuner-actions">
      ${playing ? html`<button class="btn" type="button" onClick=${stopIt}>■ Stop</button>` : html`<button class="btn btn-primary" type="button" onClick=${start}>▶ Start</button>`}
      <button class="btn" type="button" onClick=${tap} title="Tap a few times to set the tempo">Tap tempo</button>
    </div>
  </section>`;
}

function click(ctx, dest, time, level) {
  const freq = { bar: 1760, group: 1320, beat: 990, sub: 760 }[level];
  const amp = { bar: 0.9, group: 0.65, beat: 0.5, sub: 0.22 }[level];
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.value = freq;
  g.gain.setValueAtTime(amp, time);
  g.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
  osc.connect(g).connect(dest);
  osc.start(time);
  osc.stop(time + 0.06);
}
