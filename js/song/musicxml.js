// MusicXML import (score-partwise; .musicxml/.xml, and compressed .mxl).
// Notes, rests, chords, ties, multiple staves/voices, time & tempo changes, rehearsal marks
// and <harmony> chord symbols. The result goes through the same song builder as MIDI import.

import { PPQ } from './model.js';
import { buildSong } from './midi.js';

// --- a tiny XML parser (MusicXML is plain, regular XML) ------------------------------

/** Parse XML text into { name, attrs, children: [node|string] } trees. */
export function parseXml(text) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) top.children.push(m[1]);
    else if (m[2]) {
      if (stack.length > 1) stack.pop();
    } else if (m[3]) {
      const node = { name: m[3], attrs: {}, children: [] };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] ?? a[3]);
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] != null && m[6].trim()) top.children.push(decode(m[6]));
  }
  return root;
}
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

const kids = (n, name) => (n?.children || []).filter((c) => typeof c === 'object' && (!name || c.name === name));
const kid = (n, name) => kids(n, name)[0];
const text = (n) => (n ? n.children.filter((c) => typeof c === 'string').join('').trim() : '');
const num = (n, d = 0) => (n ? +text(n) : d);

// --- .mxl (zip) -----------------------------------------------------------------------

/** Extract the main score XML from a compressed .mxl file (needs DecompressionStream). */
export async function unzipMxl(buffer) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map();
  // Walk the central directory (sizes in local headers can be zero with data descriptors).
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) (eocd = i), (i = -1);
  if (eocd < 0) throw new Error('Not a zip / .mxl file');
  let p = dv.getUint32(eocd + 16, true);
  const count = dv.getUint16(eocd + 10, true);
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    files.set(name, { method, data: bytes.subarray(start, start + csize) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  const read = async (name) => {
    const f = files.get(name);
    if (!f) return null;
    if (f.method === 0) return new TextDecoder().decode(f.data);
    const out = new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
    return new TextDecoder().decode(new Uint8Array(await out.arrayBuffer()));
  };
  const container = await read('META-INF/container.xml');
  const rootPath = container && /full-path="([^"]+)"/.exec(container)?.[1];
  const main = rootPath || [...files.keys()].find((n) => /\.(xml|musicxml)$/i.test(n) && !n.startsWith('META-INF'));
  if (!main) throw new Error('No score inside the .mxl file');
  return read(main);
}

// --- MusicXML → song -------------------------------------------------------------------

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const KIND = {
  major: '',
  minor: 'm',
  augmented: 'aug',
  diminished: 'dim',
  dominant: '7',
  'major-seventh': 'maj7',
  'minor-seventh': 'm7',
  'diminished-seventh': 'dim7',
  'augmented-seventh': '+7',
  'half-diminished': 'm7b5',
  'major-minor': 'm(maj7)',
  'major-sixth': '6',
  'minor-sixth': 'm6',
  'dominant-ninth': '9',
  'major-ninth': 'maj9',
  'minor-ninth': 'm9',
  'dominant-11th': '11',
  'major-11th': 'maj11',
  'minor-11th': 'm11',
  'dominant-13th': '13',
  'major-13th': 'maj13',
  'minor-13th': 'm13',
  'suspended-second': 'sus2',
  'suspended-fourth': 'sus4',
  power: '',
};
const acc = (alter) => (alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter));

function harmonySymbol(h) {
  const root = kid(h, 'root');
  if (!root) return null;
  let sym = text(kid(root, 'root-step')) + acc(num(kid(root, 'root-alter')));
  const kindNode = kid(h, 'kind');
  const kind = text(kindNode);
  if (kind === 'none') return 'N.C.';
  sym += KIND[kind] ?? '';
  for (const d of kids(h, 'degree')) {
    const value = num(kid(d, 'degree-value'));
    const alter = num(kid(d, 'degree-alter'));
    const type = text(kid(d, 'degree-type'));
    if (type === 'add') sym += `${alter ? acc(alter) : 'add'}${value}`;
    else if (type === 'alter') sym += `${acc(alter)}${value}`;
  }
  const bass = kid(h, 'bass');
  if (bass) sym += `/${text(kid(bass, 'bass-step'))}${acc(num(kid(bass, 'bass-alter')))}`;
  return sym;
}

/** MusicXML text → song. */
export function musicXmlToSong(xml, { title } = {}) {
  const doc = parseXml(xml);
  const score = kid(doc, 'score-partwise');
  if (!score) throw new Error(kid(doc, 'score-timewise') ? 'Timewise MusicXML is not supported — export “partwise”' : 'Not a MusicXML score');
  const names = new Map(kids(kid(score, 'part-list'), 'score-part').map((sp) => [sp.attrs.id, text(kid(sp, 'part-name'))]));
  const workTitle = text(kid(kid(score, 'work'), 'work-title')) || text(kid(score, 'movement-title'));

  const parts = new Map(); // `${partId}:${staff}` → { ch, name, notes }
  const sigs = [];
  const markers = [];
  const textChords = [];
  let tempo = null;
  let first = true;
  let pickup = 0; // length of a pickup (anacrusis) bar, if the score starts with one
  let pickupSig = 0;

  for (const part of kids(score, 'part')) {
    let divisions = 1;
    let measureStart = 0;
    let beats = 4;
    let beatType = 4;
    const openTies = new Map();
    const toTicks = (d) => Math.round((d * PPQ) / divisions);
    for (const measure of kids(part, 'measure')) {
      let pos = 0;
      let maxPos = 0;
      let lastStart = 0;
      for (const el of kids(measure)) {
        if (el.name === 'attributes') {
          if (kid(el, 'divisions')) divisions = num(kid(el, 'divisions'), 1);
          const time = kid(el, 'time');
          if (time && kid(time, 'beats')) {
            beats = parseInt(text(kid(time, 'beats')), 10) || 4;
            beatType = num(kid(time, 'beat-type'), 4);
            if (first) sigs.push({ tick: measureStart, num: beats, den: beatType });
          }
        } else if (el.name === 'backup') pos -= toTicks(num(kid(el, 'duration')));
        else if (el.name === 'forward') pos += toTicks(num(kid(el, 'duration')));
        else if (el.name === 'harmony') {
          const sym = harmonySymbol(el);
          const offset = toTicks(num(kid(el, 'offset')));
          if (sym && first) textChords.push({ tick: measureStart + pos + offset, sym });
        } else if (el.name === 'direction' || el.name === 'sound') {
          const sound = el.name === 'sound' ? el : kid(el, 'sound');
          if (sound?.attrs.tempo && tempo == null) tempo = +sound.attrs.tempo;
          for (const dt of kids(el, 'direction-type')) {
            const reh = kid(dt, 'rehearsal');
            if (reh && first) markers.push({ tick: measureStart + pos, text: text(reh) });
          }
        } else if (el.name === 'note') {
          if (kid(el, 'grace')) continue;
          const dur = toTicks(num(kid(el, 'duration')));
          const isChord = !!kid(el, 'chord');
          const start = isChord ? lastStart : pos;
          if (!isChord) {
            lastStart = pos;
            pos += dur;
          }
          maxPos = Math.max(maxPos, pos);
          const pitch = kid(el, 'pitch');
          if (!pitch || kid(el, 'rest')) continue;
          const midi = (num(kid(pitch, 'octave')) + 1) * 12 + STEP[text(kid(pitch, 'step'))] + num(kid(pitch, 'alter'));
          const staff = text(kid(el, 'staff')) || '1';
          const id = `${part.attrs.id}:${staff}`;
          if (!parts.has(id)) parts.set(id, { id, ch: 0, name: `${names.get(part.attrs.id) || part.attrs.id}${staff !== '1' ? ` (staff ${staff})` : ''}`, notes: [] });
          const ties = kids(el, 'tie').map((t) => t.attrs.type);
          const tieKey = `${id}:${midi}`;
          const abs = measureStart + start;
          if (ties.includes('stop') && openTies.has(tieKey)) {
            const n = openTies.get(tieKey);
            n.dur = abs + dur - n.tick;
            if (!ties.includes('start')) openTies.delete(tieKey);
            continue;
          }
          const n = { tick: abs, dur, pitch: midi, vel: 90 };
          parts.get(id).notes.push(n);
          if (ties.includes('start')) openTies.set(tieKey, n);
        }
      }
      // Pickup bars (implicit="yes") are as long as their content; others follow the time signature.
      const sigLen = Math.round((beats * PPQ * 4) / beatType);
      const len = measure.attrs.implicit === 'yes' ? maxPos || sigLen : sigLen;
      if (first && measureStart === 0 && len < sigLen) (pickup = len), (pickupSig = sigLen);
      measureStart += len;
    }
    first = false;
  }
  const list = [...parts.values()].filter((p) => p.notes.length);
  // Shift everything so a pickup bar ends exactly on the first bar line.
  const shift = pickup ? pickupSig - pickup : 0;
  if (shift) {
    for (const pt of list) for (const n of pt.notes) n.tick += shift;
    for (const c of textChords) c.tick += shift;
    for (const mk of markers) mk.tick += shift;
    for (const sg of sigs) if (sg.tick > 0) sg.tick += shift;
  }
  if (!list.length && !textChords.length) throw new Error('No notes found in this MusicXML file');
  return buildSong({ list, sigs, markers, textChords, tempo: tempo ?? 100, title: title || workTitle || 'Imported score' });
}

/** File (.musicxml/.xml/.mxl) → song. */
export async function musicXmlFileToSong(file) {
  const title = file.name.replace(/\.[^.]+$/, '');
  const xml = /\.mxl$/i.test(file.name) ? await unzipMxl(await file.arrayBuffer()) : await file.text();
  return musicXmlToSong(xml, { title });
}
