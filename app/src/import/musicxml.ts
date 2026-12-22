// MusicXML → song. This is what MuseScore, Finale, Sibelius and Dorico export (.musicxml, .xml, or zipped as .mxl).
// Repeats are played out, and instruments like the alto saxophone end up at the pitch you hear.
import { fromProgram, instrumentLabel } from '../audio';
import { findKey } from './midi';
import { chordOf } from '../compile';
import { respell } from '../harmony';
import { PPQ, barLen, meter, newId, newSong, newTrack, normalizeSong, type Meter, type Note, type Song } from '../model';
import { readJump, unroll, type Marks } from './unroll';
import { transposeSymbol } from '@engine/lib/chords.js';

interface Node { name: string; attrs: Record<string, string>; kids: Node[]; text: string }

const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(lt|gt|quot|apos|amp));/gi, (_, d, x, n) => (d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[n]));
export function parseXml(xml: string): Node {
  const root: Node = { name: '', attrs: {}, kids: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>[]*(?:\[[^\]]*\])?[^>]*>|<\?[\s\S]*?\?>|<\/[\w:.-]+\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/g;
  for (const m of xml.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[1] != null) top.text += m[1];
    else if (m[2]) {
      const n: Node = { name: m[2], attrs: {}, kids: [], text: '' };
      for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.attrs[a[1]] = decode(a[2] ?? a[3]);
      top.kids.push(n);
      if (!m[4]) stack.push(n);
    } else if (m[0].startsWith('</')) { if (stack.length > 1) stack.pop(); }
    else if (m[0][0] !== '<') top.text += decode(m[0]);
  }
  return root;
}
const all = (n: Node | undefined, name: string) => (n?.kids ?? []).filter((k) => k.name === name);
const one = (n: Node | undefined, name: string) => n?.kids.find((k) => k.name === name);
const text = (n: Node | undefined) => (n?.text ?? '').trim();
const num = (n: Node | undefined, d = 0) => { const x = parseFloat(text(n)); return Number.isFinite(x) ? x : d; };

/** The score inside a zipped .mxl file. */
export async function unzip(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const v = new DataView(buffer);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('this file is damaged.');
  const files = new Map<string, { packed: boolean; data: Uint8Array }>();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + v.getUint16(p + 28, true)));
    const local = v.getUint32(p + 42, true);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    files.set(name, { packed: v.getUint16(p + 10, true) !== 0, data: bytes.slice(start, start + v.getUint32(p + 20, true)) });
    p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const read = async (name: string) => {
    const f = files.get(name);
    if (!f) return '';
    if (!f.packed) return toText(f.data);
    return toText(new Uint8Array(await new Response(new Blob([f.data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
  };
  const main = /full-path="([^"]+)"/.exec(await read('META-INF/container.xml'))?.[1] ?? [...files.keys()].find((n) => /\.(musicxml|xml)$/i.test(n) && !n.startsWith('META-INF'));
  if (!main || !files.has(main)) throw new Error('there is no sheet music in this file.');
  return read(main);
}
/** Some programs write UTF-16. */
export const toText = (b: Uint8Array) => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const KIND: Record<string, string> = {
  major: '', minor: 'm', augmented: 'aug', diminished: 'dim', dominant: '7', 'major-seventh': 'maj7', 'minor-seventh': 'm7', 'diminished-seventh': 'dim7', 'augmented-seventh': 'aug7', 'half-diminished': 'm7b5',
  'major-minor': 'm(maj7)', 'major-sixth': '6', 'minor-sixth': 'm6', 'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9', 'dominant-11th': '11', 'major-11th': 'maj11', 'minor-11th': 'm11',
  'dominant-13th': '13', 'major-13th': 'maj13', 'minor-13th': 'm13', 'suspended-second': 'sus2', 'suspended-fourth': 'sus4', power: '5',
};
const acc = (n: number) => (n > 0 ? '#' : 'b').repeat(Math.abs(Math.round(n)));
function harmony(h: Node): string | null {
  const kind = text(one(h, 'kind'));
  if (kind === 'none') return 'N.C.';
  const r = one(h, 'root');
  if (!r) return null;
  const root = text(one(r, 'root-step')) + acc(num(one(r, 'root-alter')));
  const more = all(h, 'degree').map((d) => {
    const alter = num(one(d, 'degree-alter'));
    const type = text(one(d, 'degree-type'));
    const value = text(one(d, 'degree-value'));
    return type === 'subtract' ? `no${value}` : type === 'add' && !alter ? `add${value}` : acc(alter) + value;
  }).join('');
  const b = one(h, 'bass');
  const bass = b ? `/${text(one(b, 'bass-step'))}${acc(num(one(b, 'bass-alter')))}` : '';
  const q = KIND[kind] ?? '';
  return [q + more, q, ''].map((x) => root + x + bass).find((x) => chordOf(x)) ?? null;
}

const UNIT: Record<string, number> = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 };
function tempoOf(d: Node): number {
  const sound = d.name === 'sound' ? d : one(d, 'sound');
  if (sound?.attrs.tempo) return +sound.attrs.tempo;
  const m = all(d, 'direction-type').map((t) => one(t, 'metronome')).find(Boolean);
  const per = parseFloat(text(one(m, 'per-minute')));
  return per ? per * (UNIT[text(one(m, 'beat-unit'))] ?? 1) * (one(m, 'beat-unit-dot') ? 1.5 : 1) : 0;
}

const MAJORS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINORS = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];

interface Written extends Marks {
  sig: Meter; len: number; short: boolean; // short: a pickup, or a bar cut in two by a repeat
  notes: { part: string; at: number; dur: number; pitch: number; tieIn: boolean; tieOut: boolean }[];
  chords: { at: number; sym: string }[]; tempos: { at: number; bpm: number }[];
  key?: { fifths: number; mode: string }; name?: string;
}

export function xmlToSong(xml: string, title: string): Song {
  const doc = parseXml(xml);
  const score = one(doc, 'score-partwise');
  if (!score) throw new Error(one(doc, 'score-timewise') ? 'this kind of MusicXML (“timewise”) can’t be read. Export it as “partwise”.' : 'this is not sheet music from a notation program.');
  const bars: Written[] = [];
  const parts = new Map<string, { name: string; drums: boolean; program: number }>();
  let moved = false; // chords were written for a transposing instrument
  let anyHarmony = -1; // the first part with chord symbols: other parts may repeat them

  all(score, 'part').forEach((part, nth) => {
    const info = all(one(score, 'part-list'), 'score-part').find((x) => x.attrs.id === part.attrs.id);
    const name = text(one(info, 'part-name')) || `Part ${nth + 1}`;
    const midi = new Map(all(info, 'midi-instrument').map((m) => [m.attrs.id, m]));
    const first = all(info, 'midi-instrument')[0];
    const program = first && one(first, 'midi-program') ? num(one(first, 'midi-program'), 1) - 1 : guess(name);
    let div = 1;
    let sig = meter(4, 4);
    let up = 0; // written pitch to the pitch you hear
    let ending: number[] | undefined;
    all(part, 'measure').forEach((m, i) => {
      const bar: Written = (bars[i] ??= { sig, len: 0, short: false, notes: [], chords: [], tempos: [] });
      const lead = nth === 0;
      const t = (n: Node | undefined) => Math.round((num(n) * PPQ) / div);
      let pos = 0;
      let start = 0;
      let len = 0;
      for (const e of m.kids) {
        if (e.name === 'attributes') {
          if (one(e, 'divisions')) div = num(one(e, 'divisions'), 1) || 1;
          const time = one(e, 'time');
          if (one(time, 'beats')) sig = meter(text(one(time, 'beats')).split('+').reduce((s, x) => s + (+x || 0), 0) || 4, num(one(time, 'beat-type'), 4));
          const tr = one(e, 'transpose');
          if (tr) up = num(one(tr, 'chromatic')) + 12 * num(one(tr, 'octave-change'));
          const k = one(e, 'key');
          // A part for a transposing instrument is written in another key, so take that back out.
          if (lead && one(k, 'fifths')) bar.key = { fifths: num(one(k, 'fifths')) + turn(up), mode: text(one(k, 'mode')) };
        } else if (e.name === 'backup') pos = Math.max(0, pos - t(one(e, 'duration')));
        else if (e.name === 'forward') len = Math.max(len, (pos += t(one(e, 'duration'))));
        else if (e.name === 'harmony') {
          const sym = harmony(e);
          if (sym && (anyHarmony < 0 || anyHarmony === nth)) {
            anyHarmony = nth;
            moved ||= up % 12 !== 0;
            bar.chords.push({ at: Math.max(0, pos + t(one(e, 'offset'))), sym: up % 12 && sym !== 'N.C.' ? transposeSymbol(sym, ((up % 12) + 12) % 12, true) : sym });
          }
        } else if (e.name === 'barline' && lead) {
          const end = one(e, 'ending');
          if (end?.attrs.type === 'start') ending = (end.attrs.number ?? '1').split(/[^\d]+/).filter(Boolean).map(Number);
          if (ending) bar.endings = ending;
          if (end && end.attrs.type !== 'start') ending = undefined;
          const rep = one(e, 'repeat')?.attrs;
          if (rep?.direction === 'forward') bar.start = true;
          if (rep?.direction === 'backward') bar.end = +rep.times || 2;
        } else if ((e.name === 'direction' || e.name === 'sound') && lead) {
          const bpm = tempoOf(e);
          if (bpm) bar.tempos.push({ at: pos, bpm: Math.round(bpm * 100) / 100 });
          const s = (e.name === 'sound' ? e : one(e, 'sound'))?.attrs ?? {};
          const types = all(e, 'direction-type');
          const words = types.flatMap((x) => all(x, 'words')).map(text).join(' ').trim();
          const mark = types.map((x) => one(x, 'rehearsal')).find(Boolean);
          if (mark) bar.name = text(mark);
          const toCoda = s.tocoda || /to coda/i.test(words);
          if (toCoda) bar.toCoda = pos ? 'after' : 'before';
          if (s.segno || types.some((x) => one(x, 'segno'))) bar.segno = true;
          if (!toCoda && (s.coda || types.some((x) => one(x, 'coda')))) bar.coda = true;
          if (s.fine || /^fine\b/i.test(words)) bar.fine = true;
          const jump = readJump(words) ?? (s.dacapo ? { to: 'start' as const, until: 'end' as const } : s.dalsegno ? { to: 'segno' as const, until: 'end' as const } : null);
          if (jump) bar.jump = jump;
        } else if (e.name === 'note') {
          if (one(e, 'grace') || one(e, 'cue')) continue;
          const dur = t(one(e, 'duration'));
          if (!one(e, 'chord')) { start = pos; pos += dur; len = Math.max(len, pos); }
          const p = one(e, 'pitch');
          const hit = one(e, 'unpitched');
          if (!p && !hit) continue;
          const drum = hit && num(one(midi.get(one(e, 'instrument')?.attrs.id ?? ''), 'midi-unpitched'), 0) - 1;
          const staff = text(one(e, 'staff')) || '1';
          const id = `${nth}:${staff}`;
          if (!parts.has(id)) parts.set(id, { name: staff === '1' ? name : `${name} ${staff}`, drums: !!hit, program });
          const ties = all(e, 'tie').map((x) => x.attrs.type);
          const pitch = p ? (num(one(p, 'octave'), 4) + 1) * 12 + (STEP[text(one(p, 'step'))] ?? 0) + Math.round(num(one(p, 'alter'))) + up : drum! > 0 ? drum! : 38;
          if (dur && pitch >= 0 && pitch < 128) bar.notes.push({ part: id, at: start, dur, pitch, tieIn: ties.includes('stop'), tieOut: ties.includes('start') });
        }
      }
      if (lead) { bar.sig = sig; if (ending) bar.endings ??= ending; }
      bar.len = Math.max(bar.len, len);
      if (m.attrs.implicit === 'yes' || i === 0) bar.short = true;
    });
  });
  if (!parts.size && !bars.some((b) => b.chords.length)) throw new Error('there are no notes in this file.');

  // A jump says "al Coda" in words, but not every program writes the words.
  const signs = { coda: bars.some((b) => b.toCoda) && bars.some((b) => b.coda), fine: bars.some((b) => b.fine) };
  for (const b of bars) if (b.jump?.until === 'end') b.jump = { ...b.jump, until: signs.coda ? 'coda' : signs.fine ? 'fine' : 'end' };

  // Lay the bars out in the order they are played. Short ones share a bar when they fit.
  const order = unroll(bars);
  const song = newSong({ title: text(one(one(score, 'work'), 'work-title')) || text(one(score, 'movement-title')) || title, meters: [], tempos: [], keys: [], sections: [] });
  const composer = all(one(score, 'identification'), 'creator').find((c) => c.attrs.type === 'composer');
  if (text(composer)) song.credit = text(composer);
  const notes = new Map<string, Note[]>([...parts.keys()].map((id) => [id, []]));
  const open = new Map<string, Note>();
  const chords: { at: number; sym: string }[] = [];
  const keys: { bar: number; fifths: number; mode: string }[] = [];
  let count = 0; // bars so far
  let tick = 0; // where the bar we are filling starts
  let used = 0; // how much of it is filled; 0: a new bar
  let size = 0;
  order.forEach((k, nth) => {
    const b = bars[k];
    const full = barLen(b.sig);
    const short = b.short && b.len > 0 && b.len < full;
    const len = short ? b.len : full;
    if (used && (!short || used + len > size)) { tick += size; used = 0; }
    let at = tick + used;
    if (!used) {
      const last = song.meters[song.meters.length - 1]?.meter;
      if (!last || last.num !== b.sig.num || last.den !== b.sig.den) song.meters.push({ bar: count, meter: b.sig });
      count++;
      size = full;
      // A pickup leads into the next bar line. Half of a bar that was cut in two starts on one.
      const next = bars[order[nth + 1]];
      if (short && next && !(next.short && next.len + len <= full)) at += full - len;
    }
    used = at - tick + len;
    if (used >= size) { tick += size; used = 0; }
    const here = count - 1;
    if (b.name) song.sections.push({ bar: here, name: b.name });
    if (b.key) keys.push({ bar: here, ...b.key });
    for (const x of b.tempos) song.tempos.push({ at: at + x.at, bpm: x.bpm });
    for (const c of b.chords) chords.push({ at: at + c.at, sym: c.sym });
    for (const n of b.notes) {
      const id = `${n.part}:${n.pitch}`;
      const before = open.get(id);
      let note: Note;
      if (n.tieIn && before && Math.abs(before.at + before.dur - at - n.at) < 5) { note = before; note.dur += n.dur; }
      else notes.get(n.part)!.push((note = { at: at + n.at, dur: n.dur, pitch: n.pitch, vel: 88 }));
      if (n.tieOut) open.set(id, note); else open.delete(id);
    }
  });
  const end = tick + (used ? size : 0);
  song.bars = count;
  song.sections = song.sections.filter((s, i, l) => l.findIndex((x) => x.bar === s.bar) === i);
  song.tempos = song.tempos.filter((x, i, l) => !i || x.bpm !== l[i - 1].bpm);

  // Keys. The file says which sharps or flats; whether it's major or minor is often left out.
  const pitched = [...notes].filter(([id]) => !parts.get(id)!.drums).flatMap(([, n]) => n);
  const heard = findKey(pitched);
  const keyOf = (k: { fifths: number; mode: string }) => {
    let i = k.fifths + 7;
    while (i < 0) i += 12;
    while (i > 14) i -= 12;
    const minor = k.mode ? k.mode === 'minor' : heard.scale === 'minor' && heard.key === MINORS[i];
    return minor ? { key: MINORS[i], scale: 'minor' } : { key: MAJORS[i], scale: 'major' };
  };
  Object.assign(song, keys.length ? keyOf(keys[0]) : heard);
  let now = `${song.key} ${song.scale}`;
  for (const k of keys) {
    const x = keyOf(k);
    if (`${x.key} ${x.scale}` === now) continue;
    now = `${x.key} ${x.scale}`;
    song.keys = [...song.keys.filter((y) => y.bar !== k.bar), { bar: k.bar, ...x }];
  }

  const place = (id: string) => [{ id: newId(), at: 0, dur: end, pattern: id }];
  if (chords.length) {
    const id = newId();
    song.patterns[id] = { id, name: 'Chords', type: 'chords', len: end, chords: chords.map((c) => ({ at: c.at, sym: moved && c.sym !== 'N.C.' ? respell(c.sym, song) : c.sym })), voicing: 'rh', rhythm: 'sustain' };
    // With one melody the chords are the backing. A full arrangement already has them.
    song.tracks.push(newTrack({ name: 'Chords', volume: 0.5, mute: parts.size > 1, clips: place(id) }));
  }
  [...parts].forEach(([key, p], i) => {
    const list = notes.get(key)!;
    if (!list.length) return;
    const id = newId();
    const instrument = p.drums ? 'drums' : fromProgram(p.program);
    list.sort((a, b) => a.at - b.at || a.pitch - b.pitch);
    song.patterns[id] = { id, name: p.name, type: 'notes', len: end, notes: list };
    song.tracks.push(newTrack({ name: p.name || instrumentLabel(instrument), kind: p.drums ? 'drums' : 'pitched', instrument, color: (i + 1) % 8, clips: place(id) }));
  });
  return normalizeSong(song);
}
/** How far a transposition moves the key signature. Up a semitone is seven sharps, or five flats. */
const turn = (up: number) => { const x = ((((up * 7) % 12) + 12) % 12); return x > 6 ? x - 12 : x; };
/** No sound given: go by the name of the part. */
function guess(name: string): number {
  const list: [RegExp, number][] = [[/bass(?!oon)/i, 33], [/guitar/i, 25], [/alto/i, 65], [/tenor|sax/i, 66], [/trumpet|cornet/i, 56], [/flute|piccolo/i, 73], [/clarinet/i, 71], [/violin|viola/i, 40], [/cello/i, 42], [/voice|vocal|choir|soprano/i, 52], [/organ/i, 16]];
  return list.find(([re]) => re.test(name))?.[1] ?? 0;
}
