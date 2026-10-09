// Browser-only harness for tuning the experimental OMR against real engraving:
// engrave bars with VexFlow, rasterise, and read them back. Use from the dev console:
//   const h = await import('/tests/fixtures/omr-engrave.js'); await h.runAll();

import { loadVexFlow } from '../../js/notation/render.js';
import { binarize, readScore } from '../../js/song/omr.js';

export async function engrave(bars, { key = null, scale = 2 } = {}) {
  const VF = await loadVexFlow();
  const W = 1300;
  const div = document.createElement('div');
  document.body.append(div);
  const r = new VF.Renderer(div, VF.Renderer.Backends.SVG);
  r.resize(W, 200);
  const ctx = r.getContext();
  let x = 10;
  bars.forEach((b, i) => {
    const w = i === 0 ? 380 : 300;
    const st = new VF.Stave(x, 40, w);
    if (i === 0) {
      st.addClef('treble');
      if (key) st.addKeySignature(key);
      st.addTimeSignature('4/4');
    }
    st.setContext(ctx).draw();
    const notes = b.map(([k, d]) => new VF.StaveNote({ keys: [k], duration: d }));
    const v = new VF.Voice({ num_beats: 4, beat_value: 4 }).addTickables(notes);
    new VF.Formatter().joinVoices([v]).format([v], w - (i === 0 ? 140 : 40));
    v.draw(ctx, st);
    VF.Beam.generateBeams(notes).forEach((bm) => bm.setContext(ctx).draw());
    x += w;
  });
  const svg = div.querySelector('svg');
  svg.setAttribute('width', W);
  svg.setAttribute('height', 200);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  const img = new Image();
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = rej;
    img.src = url;
  });
  const c = document.createElement('canvas');
  c.width = W * scale;
  c.height = 200 * scale;
  const cx = c.getContext('2d');
  cx.fillStyle = '#fff';
  cx.fillRect(0, 0, c.width, c.height);
  cx.drawImage(img, 0, 0, c.width, c.height);
  div.remove();
  return binarize(cx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}

export const CASES = [
  {
    name: 'quarters, halves, eighths, whole',
    bars: [
      [['e/4', 'q'], ['g/4', 'q'], ['b/4', 'h']],
      [['c/5', 'q'], ['a/4', 'q'], ['f/4', 'q'], ['d/4', 'q']],
      [['c/4', '8'], ['d/4', '8'], ['e/4', '8'], ['f/4', '8'], ['g/4', 'h']],
      [['d/5', 'w']],
    ],
    want: '64:480 67:480 71:960 72:480 69:480 65:480 62:480 60:240 62:240 64:240 65:240 67:960 74:1920',
  },
  {
    name: 'same in D major (2 sharps)',
    key: 'D',
    keySig: 2,
    bars: [
      [['e/4', 'q'], ['g/4', 'q'], ['b/4', 'h']],
      [['c/5', 'q'], ['a/4', 'q'], ['f/4', 'q'], ['d/4', 'q']],
      [['c/4', '8'], ['d/4', '8'], ['e/4', '8'], ['f/4', '8'], ['g/4', 'h']],
      [['d/5', 'w']],
    ],
    want: '64:480 67:480 71:960 73:480 69:480 66:480 62:480 61:240 62:240 64:240 66:240 67:960 74:1920',
  },
  {
    name: 'beamed eighth line',
    bars: [
      [['a/4', '8'], ['c/5', '8'], ['e/5', '8'], ['d/5', '8'], ['c/5', '8'], ['a/4', '8'], ['f/4', '8'], ['e/4', '8']],
      [['f/4', 'q'], ['a/4', 'q'], ['g/4', 'h']],
    ],
    want: '69:240 72:240 76:240 74:240 72:240 69:240 65:240 64:240 65:480 69:480 67:960',
  },
];

export async function runAll() {
  const out = {};
  for (const c of CASES) {
    const got = readScore(await engrave(c.bars, { key: c.key }), { keySig: c.keySig || 0 })
      .notes.map((n) => `${n.pitch}:${n.dur}`)
      .join(' ');
    out[c.name] = got === c.want ? 'exact' : { got, want: c.want };
  }
  return out;
}
