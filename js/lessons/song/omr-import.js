// "Read sheet music (experimental)" dialog: image or PDF → detected notes → new song.
// Shows exactly what was recognised on top of the page, so you can judge before loading.

import { html, useState, useRef, useEffect } from '../../vendor/preact-htm.js';
import { binarize, readScore } from '../../song/omr.js';
import { buildSong } from '../../song/midi.js';
import { Select, Seg } from '../../ui/preact-controls.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs';
const MAX_W = 1800;

const KEY_SIGS = [
  [-6, '6 ♭ (G♭ / E♭m)'],
  [-5, '5 ♭ (D♭ / B♭m)'],
  [-4, '4 ♭ (A♭ / Fm)'],
  [-3, '3 ♭ (E♭ / Cm)'],
  [-2, '2 ♭ (B♭ / Gm)'],
  [-1, '1 ♭ (F / Dm)'],
  [0, 'No sharps or flats (C / Am)'],
  [1, '1 ♯ (G / Em)'],
  [2, '2 ♯ (D / Bm)'],
  [3, '3 ♯ (A / F♯m)'],
  [4, '4 ♯ (E / C♯m)'],
  [5, '5 ♯ (B / G♯m)'],
  [6, '6 ♯ (F♯ / D♯m)'],
];

/** Load an image or the pages of a PDF as canvases. */
async function loadPages(file) {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    const pdfjs = await import(PDFJS);
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages = [];
    for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
      const page = await doc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, MAX_W / vp1.width) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      pages.push(canvas);
    }
    return pages;
  }
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_W / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return [canvas];
}

export function OmrImportDialog({ onClose, onLoad }) {
  const [stage, setStage] = useState('pick'); // pick | working | done | error
  const [clef, setClef] = useState('treble');
  const [keySig, setKeySig] = useState('0');
  const [meter, setMeter] = useState('4');
  const [pages, setPages] = useState(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('Scanned score');
  const fileRef = useRef(null);
  const previewRef = useRef(null);

  // Recognise (again) whenever the pages or the clef/key change.
  const results = pages
    ? pages.map((canvas) => {
        const ctx = canvas.getContext('2d');
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return { canvas, ...readScore(binarize(data, canvas.width, canvas.height), { clef, keySig: +keySig }) };
      })
    : [];
  const allNotes = [];
  let offset = 0;
  for (const r of results) {
    for (const n of r.notes) allNotes.push({ ...n, tick: n.tick + offset });
    offset += r.notes.reduce((m, n) => Math.max(m, n.tick + n.dur), 0);
  }

  // Draw the overlay of the first page.
  useEffect(() => {
    const host = previewRef.current;
    if (!host || !results.length) return;
    const r = results[0];
    const c = document.createElement('canvas');
    c.width = r.canvas.width;
    c.height = r.canvas.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(r.canvas, 0, 0);
    for (const st of r.staves) {
      ctx.strokeStyle = 'rgba(47,111,214,0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(st.left, st.top - 4, st.right - st.left, st.spacing * 4 + 8);
    }
    for (const e of r.events) {
      const s = e.staff.spacing;
      if (e.barline) {
        ctx.fillStyle = 'rgba(139,92,246,0.7)';
        ctx.fillRect(e.x - 1, e.staff.top - s, 3, s * 6);
        continue;
      }
      ctx.strokeStyle = e.dur >= 1920 ? '#3e9b4f' : e.dur >= 960 ? '#d6409f' : e.dur >= 480 ? '#e8590c' : '#12a594';
      ctx.lineWidth = 3;
      for (const p of e.positions) {
        ctx.beginPath();
        ctx.ellipse(e.x, e.staff.top + (p * s) / 2, s * 0.8, s * 0.6, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    c.className = 'omr-preview';
    host.replaceChildren(c);
  });

  async function onFile(file) {
    setStage('working');
    setName(file.name.replace(/\.[^.]+$/, ''));
    try {
      const p = await loadPages(file);
      setPages(p);
      setStage('done');
    } catch (err) {
      setError(err?.message || String(err));
      setStage('error');
    }
  }

  const load = () => {
    const song = buildSong({
      list: [{ id: 'm', ch: 0, name: 'Melody', notes: allNotes.map((n) => ({ ...n, vel: 90 })) }],
      sigs: [{ tick: 0, num: +meter, den: 4 }],
      tempo: 90,
      title: name,
    });
    for (const s of song.sections) {
      s.drums = { gen: { style: 'none' } };
      s.bass = { gen: { style: 'none' } };
    }
    onLoad(song);
  };

  const staffCount = results.reduce((a, r) => a + r.staves.length, 0);
  return html`<div class="share-dialog panel audio-dialog omr-dialog" role="dialog" aria-label="Read sheet music">
    <div class="dialog-head">
      <strong>Read sheet music <span class="badge">experimental</span></strong>
      <button class="arr-remove" type="button" title="Close" onClick=${onClose}>×</button>
    </div>
    <p class="muted small">
      For clean, printed, single-line music (a lead-sheet melody). Reads note pitches and simple rhythms (whole, half, quarter, eighth);
      accidentals in the music, rests, dots and ties aren't read yet. Runs entirely in your browser.
    </p>
    <div class="audio-opts">
      <${Seg}
        value=${clef}
        options=${[
          { value: 'treble', label: 'Treble clef' },
          { value: 'bass', label: 'Bass clef' },
        ]}
        onChange=${setClef}
      />
      <${Select} title="Key signature" value=${keySig} options=${KEY_SIGS.map(([v, l]) => ({ value: String(v), label: l }))} onChange=${setKeySig} />
      <${Seg}
        value=${meter}
        options=${[
          { value: '4', label: '4/4' },
          { value: '3', label: '3/4' },
          { value: '2', label: '2/4' },
        ]}
        onChange=${setMeter}
      />
    </div>
    ${stage === 'pick' &&
    html`<div class="share-actions">
      <button class="btn btn-primary" type="button" onClick=${() => fileRef.current.click()}>Choose image or PDF…</button>
    </div>`}
    <input
      type="file"
      accept="image/*,.pdf,application/pdf"
      hidden
      ref=${fileRef}
      onChange=${(e) => {
        const f = e.target.files[0];
        e.target.value = '';
        if (f) onFile(f);
      }}
    />
    ${stage === 'working' && html`<p>Reading the page…</p>`}
    ${stage === 'error' && html`<p class="tuner-error">${error}</p>`}
    ${stage === 'done' &&
    html`<p>
        <strong>${allNotes.length} notes</strong>
        <span class="muted"> on ${staffCount} staff line${staffCount === 1 ? '' : 's'}${pages.length > 1 ? ` across ${pages.length} pages (preview shows page 1)` : ''}</span>
      </p>
      <p class="muted small">Circles: <span style="color:#3e9b4f">whole</span> · <span style="color:#d6409f">half</span> · <span style="color:#e8590c">quarter</span> · <span style="color:#12a594">eighth</span>; purple = barline.</p>
      <div class="omr-scroll" ref=${previewRef}></div>
      <div class="share-actions">
        <button class="btn" type="button" onClick=${() => fileRef.current.click()}>Another file…</button>
        <button class="btn btn-primary" type="button" disabled=${!allNotes.length} onClick=${load}>Load as a new song</button>
      </div>`}
  </div>`;
}
