// "From audio" dialog: analyse an audio file (or a quick microphone recording) into a sketch.
// Everything runs in the browser; nothing is uploaded.

import { html, useState, useRef } from '../../vendor/preact-htm.js';
import { getAudio } from '../../lib/audio.js';
import { analyse, analysisToSong, decodeToMono } from '../../song/audio-analysis.js';
import { pretty } from '../../lib/theory.js';
import { Seg, Toggle } from '../../ui/preact-controls.js';

export function AudioImportDialog({ onClose, onLoad }) {
  const [stage, setStage] = useState('pick'); // pick | recording | working | done | error
  const [progress, setProgress] = useState({ label: '', p: 0 });
  const [opts, setOpts] = useState({ melody: false, beatsPerBar: 4, beatsPerChord: 1 });
  const [result, setResult] = useState(null);
  const [factor, setFactor] = useState(1);
  const [error, setError] = useState('');
  const [name, setName] = useState('From audio');
  const rec = useRef(null);
  const fileRef = useRef(null);

  async function run(arrayBuffer, title, forceMelody = false) {
    setStage('working');
    setName(title);
    try {
      const { ctx } = getAudio();
      setProgress({ label: 'Decoding', p: 0 });
      const { samples, sampleRate, truncated } = await decodeToMono(arrayBuffer, ctx);
      const r = await analyse(samples, sampleRate, {
        beatsPerChord: opts.beatsPerChord,
        melody: opts.melody || forceMelody,
        onProgress: (label, p) => setProgress({ label, p }),
      });
      setResult({ ...r, truncated });
      setFactor(1);
      setStage('done');
    } catch (err) {
      setError(err?.message || String(err));
      setStage('error');
    }
  }

  async function startRecording() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mr.mimeType });
        run(await blob.arrayBuffer(), 'Recorded idea', true);
      };
      mr.start();
      rec.current = { mr, t0: Date.now() };
      setStage('recording');
    } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Microphone access was blocked.' : err?.message || String(err));
      setStage('error');
    }
  }

  const load = async () => {
    const song = await analysisToSong(result, { beatsPerBar: opts.beatsPerBar, tempoFactor: factor, title: name });
    onLoad(song);
  };

  return html`<div class="share-dialog panel audio-dialog" role="dialog" aria-label="Song from audio">
    <div class="dialog-head">
      <strong>Song from audio</strong>
      <button class="arr-remove" type="button" title="Close" onClick=${onClose}>×</button>
    </div>
    ${stage === 'pick' &&
    html`<p class="muted">
        Detects the tempo, beats and chords of a recording, and optionally a melody, then turns them into a sketch.
        Works best on steady music with clear harmony; expect to tidy up the result. Runs entirely in your browser.
      </p>
      <div class="audio-opts">
        <${Seg}
          value=${String(opts.beatsPerBar)}
          options=${[
            { value: '4', label: '4/4' },
            { value: '3', label: '3/4' },
          ]}
          onChange=${(v) => setOpts({ ...opts, beatsPerBar: +v })}
        />
        <${Seg}
          value=${String(opts.beatsPerChord)}
          options=${[
            { value: '1', label: 'Chords per beat' },
            { value: '2', label: 'per 2 beats' },
          ]}
          onChange=${(v) => setOpts({ ...opts, beatsPerChord: +v })}
        />
        <${Toggle} label="Melody (solo / humming only)" value=${opts.melody} onChange=${(v) => setOpts({ ...opts, melody: v })} />
      </div>
      <div class="share-actions">
        <button class="btn" type="button" onClick=${startRecording} title="Hum or play an idea; the melody and a guess at chords become a sketch">🎤 Record an idea</button>
        <button class="btn btn-primary" type="button" onClick=${() => fileRef.current.click()}>Choose audio file…</button>
        <input
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac"
          hidden
          ref=${fileRef}
          onChange=${async (e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (f) run(await f.arrayBuffer(), f.name.replace(/\.[^.]+$/, ''));
          }}
        />
      </div>`}
    ${stage === 'recording' &&
    html`<p><span class="rec-dot">● REC</span> Hum or play your idea, then press stop.</p>
      <div class="share-actions">
        <button class="btn btn-primary" type="button" onClick=${() => rec.current.mr.stop()}>■ Stop & analyse</button>
      </div>`}
    ${stage === 'working' &&
    html`<p>${progress.label}…</p>
      <div class="pos-track"><span class="pos-fill" style=${{ width: `${Math.round(progress.p * 100)}%` }}></span></div>`}
    ${stage === 'done' &&
    result &&
    html`<div class="audio-result">
        <p>
          <strong>${Math.round(result.bpm * factor)} bpm</strong>
          <span class="muted"> · ${result.beats.length} beats · ${result.chords.length} chord changes${result.melody.length ? ` · ${result.melody.length} melody notes` : ''}</span>
        </p>
        <div class="inline">
          <span class="muted small">Tempo feels wrong?</span>
          <${Seg}
            value=${String(factor)}
            options=${[
              { value: '0.5', label: '÷2' },
              { value: '1', label: 'As detected' },
              { value: '2', label: '×2' },
            ]}
            onChange=${(v) => setFactor(+v)}
          />
        </div>
        <p class="audio-chords">${result.chords.slice(0, 16).map((c) => html`<span class="chip">${pretty(c.sym)}</span>`)}${result.chords.length > 16 ? '…' : ''}</p>
        ${result.truncated && html`<p class="muted small">Only the first 4 minutes were analysed.</p>`}
      </div>
      <div class="share-actions">
        <button class="btn" type="button" onClick=${() => setStage('pick')}>Try another</button>
        <button class="btn btn-primary" type="button" onClick=${load}>Load as a new song</button>
      </div>`}
    ${stage === 'error' &&
    html`<p class="tuner-error">${error || 'Something went wrong.'}</p>
      <div class="share-actions"><button class="btn" type="button" onClick=${() => setStage('pick')}>Back</button></div>`}
  </div>`;
}
