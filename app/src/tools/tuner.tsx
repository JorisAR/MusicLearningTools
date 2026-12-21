// Tuner: microphone → pitch → nearest note and how far off it is.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Field, Seg, Select, Stepper } from '../ui/bits';
import { audioCtx, preview } from '../audio';
import { pref, playing, togglePlay } from '../state';
import { stopMetronome } from './metronome';
import { detectPitch, freqToMidi } from '@engine/lib/pitch.js';
import { SHARP_NAMES, FLAT_NAMES, pretty } from '@engine/lib/theory.js';

type Mode = 'any' | 'guitar' | 'bass';
const STRINGS: Record<string, [string, number][]> = {
  guitar: [['E', 40], ['A', 45], ['D', 50], ['G', 55], ['B', 59], ['e', 64]],
  bass: [['E', 28], ['A', 33], ['D', 38], ['G', 43]],
};
const mode = pref<Mode>('tunerMode', 'any');
const a4 = pref('a4', 440);
const written = pref('tunerWritten', '0'); // semitones from concert pitch to written pitch

export function Tuner() {
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const [midi, setMidi] = useState<number | null>(null);
  const live = useRef<{ stream: MediaStream | null; timer: number; seen: number[]; src: AudioNode | null }>({ stream: null, timer: 0, seen: [], src: null });

  const stop = () => {
    const l = live.current;
    clearInterval(l.timer);
    l.src?.disconnect();
    l.stream?.getTracks().forEach((t) => t.stop());
    l.stream = null;
    setOn(false);
    setMidi(null);
  };
  useEffect(() => stop, []);

  async function start() {
    if (playing.value) togglePlay();
    stopMetronome();
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) return setError('The microphone only works on a secure (https) page.');
    try {
      const l = live.current;
      l.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = audioCtx();
      const an = ctx.createAnalyser();
      an.fftSize = 4096;
      l.src = ctx.createMediaStreamSource(l.stream);
      l.src.connect(an);
      const buf = new Float32Array(an.fftSize);
      l.seen = [];
      l.timer = window.setInterval(() => {
        an.getFloatTimeDomainData(buf);
        const r = detectPitch(buf, ctx.sampleRate, { minFreq: 28, maxFreq: 1500 });
        if (r && r.clarity > 0.8) l.seen.push(r.freq);
        else l.seen.shift();
        if (l.seen.length > 5) l.seen.shift();
        if (!l.seen.length) return setMidi(null);
        const mid = [...l.seen].sort((x, y) => x - y)[l.seen.length >> 1]; // the median keeps the needle steady
        setMidi(freqToMidi(mid, a4.value));
      }, 60);
      setOn(true);
    } catch (err) {
      setError((err as Error).name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this site, then start again.' : (err as Error).name === 'NotFoundError' ? 'No microphone found.' : 'The microphone could not be started.');
    }
  }

  const strings = STRINGS[mode.value];
  const target = midi == null ? null : strings ? strings.reduce((b, s) => (Math.abs(s[1] - midi) < Math.abs(b - midi) ? s[1] : b), strings[0][1]) : Math.round(midi);
  const cents = midi == null || target == null ? 0 : (midi - target) * 100;
  const ok = midi != null && Math.abs(cents) < 5;
  const angle = Math.max(-50, Math.min(50, cents)) * 1.2;
  const shift = strings ? 0 : +written.value;
  const label = target == null ? '–' : pretty((shift ? FLAT_NAMES : SHARP_NAMES)[(target + shift) % 12]);
  return (
    <div class="stack">
      <Seg label="Instrument" value={mode.value} options={[['any', 'Any note'], ['guitar', 'Guitar'], ['bass', 'Bass']]} onChange={(v) => (mode.value = v)} />
      <div class="tuner-face">
        <svg viewBox="-110 -108 220 118" role="img" aria-label={target == null ? 'No note heard' : `${label}, ${Math.round(cents)} cents`}>
          {Array.from({ length: 21 }, (_, i) => (i - 10) * 5).map((c) => (
            <line key={c} x1="0" x2="0" y1={c % 25 === 0 ? -84 : -92} y2="-100" stroke={Math.abs(c) <= 5 ? 'var(--cool)' : 'var(--dim)'} stroke-width={c === 0 ? 3 : 1.5} transform={`rotate(${c * 1.2})`} />
          ))}
          <text x="-96" y="-28" fill="var(--dim)" font-size="10" text-anchor="middle">flat</text>
          <text x="96" y="-28" fill="var(--dim)" font-size="10" text-anchor="middle">sharp</text>
          <g style={{ transform: `rotate(${angle}deg)`, transition: 'transform 90ms linear' }} opacity={midi == null ? 0.25 : 1}>
            <path d="M-2.500 0 0-88 2.500 0z" fill={ok ? 'var(--cool)' : 'var(--accent)'} />
          </g>
          <circle r="6" fill="var(--text)" />
        </svg>
        <div class={`tuner-note ${ok ? 'ok' : ''}`}>{label}</div>
        <p class="hint num">{midi == null ? (on ? 'Play a note' : ' ') : ok ? 'In tune' : `${Math.abs(Math.round(cents))} cents ${cents < 0 ? 'flat, tune up' : 'sharp, tune down'}`}</p>
      </div>
      {strings && (
        <div class="strings" style={{ justifyContent: 'center' }}>
          {strings.map(([n, m]) => <button type="button" key={m} class={m === target ? 'on' : ''} title="Hear this string" aria-label={`Hear the ${n} string`} onClick={() => preview(mode.value === 'bass' ? 'fingerBass' : 'steel', [m], 2)}>{n}</button>)}
        </div>
      )}
      <button type="button" class={`btn ${on ? '' : 'main'}`} onClick={() => (on ? stop() : start())}>{on ? 'Stop listening' : 'Start tuning'}</button>
      {error && <p class="bad" role="alert">{error}</p>}
      <div class="row">
        <Field label="A4 (Hz)"><Stepper label="Reference pitch" min={415} max={466} value={a4.value} onChange={(v) => (a4.value = v)} /></Field>
        {!strings && <Field label="Show notes as"><Select label="Written pitch" value={written.value} options={[['0', 'Concert pitch'], ['9', 'Alto or bari sax (E♭)'], ['2', 'Tenor or soprano sax (B♭)']]} onChange={(v) => (written.value = v)} /></Field>}
      </div>
    </div>
  );
}
