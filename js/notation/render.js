// Draw score data (see score.js) with VexFlow, loaded on demand from a CDN.
// Returns a handle to highlight the note at a given tick during playback.

import { vfKey } from './score.js';
import { pretty } from '../lib/theory.js';

const VEXFLOW_URL = 'https://cdn.jsdelivr.net/npm/vexflow@4.2.5/build/cjs/vexflow-bravura.js';
let loading = null;

export function loadVexFlow() {
  if (window.Vex?.Flow) return Promise.resolve(window.Vex.Flow);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = VEXFLOW_URL;
    s.onload = () => (window.Vex?.Flow ? resolve(window.Vex.Flow) : reject(new Error('VexFlow did not load')));
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not download the notation library (offline?)'));
    };
    document.head.append(s);
  });
  return loading;
}

const ROW_H = { treble: 110, bass: 110, tab: 100 };

/**
 * @param VF     Vex.Flow
 * @param host   element to draw into (emptied)
 * @param score  buildScore(...) result
 * @param opts   { width }
 * @returns { highlight(tick), barAt(tick) }
 */
export function renderScore(VF, host, score, { width = 900 } = {}) {
  host.replaceChildren();
  const { bars, staves, symbols, key, flats } = score;
  const first = 120; // extra room on the first bar of a line for clef/key/time
  const perLine = Math.max(1, Math.floor((width - first) / 230));
  const lines = [];
  for (let i = 0; i < bars.length; i += perLine) lines.push(bars.slice(i, i + perLine).map((_, k) => i + k));
  const lineH = staves.reduce((a, st) => a + ROW_H[st.clef === 'tab' ? 'tab' : 'treble'], 0) + 30;
  const height = lines.length * lineH + 20;

  const renderer = new VF.Renderer(host, VF.Renderer.Backends.SVG);
  renderer.resize(width, height);
  const ctx = renderer.getContext();
  ctx.setFont('Arial', 10);

  const tickables = []; // { tick, end, notes: [StaveNote|TabNote] } for highlighting
  const barBoxes = []; // { tick, end, x, y, w, h }
  const prevLast = staves.map(() => null); // last note of the previous bar per staff (for ties across bars)

  lines.forEach((barIdxs, li) => {
    const y0 = 10 + li * lineH;
    let x = 10;
    barIdxs.forEach((bi, k) => {
      const bar = bars[bi];
      const isFirst = k === 0;
      const meterChanged = bi === 0 || JSON.stringify(bars[bi - 1].meter) !== JSON.stringify(bar.meter);
      const w = (width - 20 - first) / barIdxs.length + (isFirst ? first : 0);
      let y = y0;
      const drawnStaves = [];
      staves.forEach((st, si) => {
        const isTab = st.clef === 'tab';
        const stave = isTab ? new VF.TabStave(x, y, w) : new VF.Stave(x, y, w);
        if (isFirst) {
          if (isTab) stave.addClef('tab');
          else stave.addClef(st.clef).addKeySignature(key);
        }
        if (!isTab && (meterChanged || (isFirst && li === 0))) stave.addTimeSignature(`${bar.meter.num}/${bar.meter.den}`);
        stave.setContext(ctx).draw();
        drawnStaves.push(stave);

        const notes = st.bars[bi].map((p) => makeNote(VF, p, st, flats));
        // Chord symbols above the first staff.
        if (st.chords) {
          for (const sym of symbols[bi]) {
            const idx = st.bars[bi].findIndex((p) => p.start === sym.start);
            const target = notes[idx >= 0 ? idx : 0];
            if (target) target.addModifier(new VF.Annotation(pretty(sym.sym)).setFont('Arial', 13, 'bold').setVerticalJustification(VF.Annotation.VerticalJustify.TOP), 0);
          }
        }
        const voice = new VF.Voice({ num_beats: bar.meter.num, beat_value: bar.meter.den }).setMode(VF.Voice.Mode.SOFT);
        voice.addTickables(notes);
        if (!isTab) VF.Accidental.applyAccidentals([voice], key);
        new VF.Formatter().joinVoices([voice]).format([voice], Math.max(40, stave.getNoteEndX() - stave.getNoteStartX() - 10));
        // Beams must exist before the notes are drawn, or the notes keep their flags.
        let beams = [];
        if (!isTab) {
          try {
            beams = VF.Beam.generateBeams(notes.filter((n) => !n.isRest?.()), { groups: [new VF.Fraction(bar.meter.den === 8 ? 3 : 2, 8)] });
          } catch {}
        }
        voice.draw(ctx, stave);
        beams.forEach((b) => b.setContext(ctx).draw());
        // Ties (within the bar, and from the previous bar).
        st.bars[bi].forEach((p, i) => {
          if (isTab) return;
          if (i === 0 && prevLast[si]?.p.tie && !p.rest && prevLast[si].li === li)
            new VF.StaveTie({ first_note: prevLast[si].n, last_note: notes[0], first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
          if (p.tie && notes[i + 1] && !st.bars[bi][i + 1].rest)
            new VF.StaveTie({ first_note: notes[i], last_note: notes[i + 1], first_indices: p.pitches.map((_, j) => j), last_indices: p.pitches.map((_, j) => j) }).setContext(ctx).draw();
        });
        const lastP = st.bars[bi][st.bars[bi].length - 1];
        prevLast[si] = lastP ? { p: lastP, n: notes[notes.length - 1], li } : null;

        st.bars[bi].forEach((p, i) => {
          if (p.rest) return;
          const t = bar.tick + p.start;
          let entry = tickables.find((e) => e.tick === t);
          if (!entry) tickables.push((entry = { tick: t, end: t + p.ticks, notes: [] }));
          entry.notes.push(notes[i]);
        });
        y += ROW_H[isTab ? 'tab' : 'treble'];
      });
      if (staves.length > 1 && isFirst) {
        const top = drawnStaves[0];
        const bottom = drawnStaves[drawnStaves.length - 1];
        new VF.StaveConnector(top, bottom).setType(staves[1].clef === 'bass' ? VF.StaveConnector.type.BRACE : VF.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
        new VF.StaveConnector(top, bottom).setType(VF.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
      }
      barBoxes.push({ tick: bar.tick, end: bar.tick + bar.length, x, y: y0, w, h: y - y0 });
      x += w;
    });
  });

  const svg = host.querySelector('svg');
  svg.classList.add('score-svg');
  // Bar highlight rectangle (behind the notes).
  const hl = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  hl.setAttribute('class', 'score-bar-hl');
  hl.setAttribute('rx', '6');
  svg.insertBefore(hl, svg.firstChild);

  let lit = [];
  return {
    height,
    highlight(tick) {
      lit.forEach((el) => el.classList.remove('score-playing'));
      lit = [];
      const box = barBoxes.find((b) => tick >= b.tick && tick < b.end);
      if (!box) {
        hl.setAttribute('width', '0');
        return null;
      }
      hl.setAttribute('x', box.x);
      hl.setAttribute('y', box.y + 18);
      hl.setAttribute('width', box.w);
      hl.setAttribute('height', box.h - 10);
      const entry = tickables.find((e) => tick >= e.tick && tick < e.end);
      if (entry)
        for (const n of entry.notes) {
          const el = n.getSVGElement?.() ?? document.getElementById(`vf-${n.getAttribute('id')}`);
          if (el) {
            el.classList.add('score-playing');
            lit.push(el);
          }
        }
      return box;
    },
  };
}

function makeNote(VF, p, st, flats) {
  const isTab = st.clef === 'tab';
  const dur = p.dur + (p.dots ? 'd' : '') + (p.rest ? 'r' : '');
  if (isTab) {
    if (p.rest || !p.gtr?.length) return addDots(VF, new VF.TabNote({ positions: [{ str: 3, fret: '' }], duration: p.dur + (p.dots ? 'd' : '') + 'r' }), p);
    const positions = p.gtr.map((g) => ({ str: 6 - g.s, fret: g.f }));
    return addDots(VF, new VF.TabNote({ positions, duration: p.dur + (p.dots ? 'd' : '') }), p);
  }
  const restKey = st.clef === 'bass' ? 'd/3' : 'b/4';
  const keys = p.rest ? [restKey] : p.pitches.map((m) => vfKey(m, flats));
  const note = new VF.StaveNote({ keys, duration: dur, clef: st.clef, ...(p.slash ? { type: 's' } : {}), auto_stem: true });
  return addDots(VF, note, p);
}

function addDots(VF, note, p) {
  if (p.dots) VF.Dot.buildAndAttach([note], { all: true });
  return note;
}
