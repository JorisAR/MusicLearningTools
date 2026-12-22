// iReal Pro charts: links that start with irealb:// or irealbook://, or the web page the app exports.
// The format: https://www.irealpro.com/ireal-pro-custom-chord-chart-protocol. The way irealb links are mixed up
// is described by the MIT-licensed ireal-reader (github.com/pianosnake/ireal-reader).
import { chordsToText } from '../chordtext';
import { chordOf } from '../compile';
import { feelOf, makeBacking, rollPlan, type BackingPlan, type Section } from '../bands';
import type { Rng } from '../harmony';
import { barLen, meter, type ChordAt, type Meter, type Song } from '../model';
import { readJump, unroll, type Marks } from './unroll';

export interface Chart { title: string; composer: string; style: string; key: string; scale: string; bpm: number; music: string }

const START = '1r34LbKcu7';
/** Links swap letters around in blocks of fifty. Doing it again puts them back. */
export function unmix(s: string): string {
  let out = '';
  while (s.length > 50) {
    const p = [...s.slice(0, 50)];
    s = s.slice(50);
    if (s.length >= 2) for (let i = 0; i < 24; i++) if (i < 5 || i >= 10) [p[i], p[49 - i]] = [p[49 - i], p[i]];
    out += p.join('');
  }
  return out + s;
}

/** All charts in a link, or in a page or text with links in it. */
export function readCharts(text: string): Chart[] {
  const out: Chart[] = [];
  for (const [, book, raw] of text.matchAll(/ireal(b|book):\/\/([^"'<>\r\n]+)/g)) {
    let body = raw.replace(/&amp;/g, '&');
    try { body = decodeURIComponent(body); } catch { /* it wasn't encoded */ }
    const add = (title: string, composer: string, style: string, key: string, music: string, bpm = 0) =>
      out.push({ title: title.trim() || 'Untitled', composer: composer.trim(), style: style.trim(), key: key.replace('-', '').trim() || 'C', scale: key.includes('-') ? 'minor' : 'major', bpm, music });
    if (book === 'book') {
      const p = body.split('=');
      for (let i = 0; i + 5 < p.length; i += 6) add(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 5]);
      continue;
    }
    for (const song of body.split('===')) {
      const p = song.split(/=+/).filter(Boolean);
      const at = p.findIndex((x) => x.startsWith(START));
      if (at < 3) continue; // the name of the playlist
      const n = p.slice(at + 1).filter((x) => /^\d+$/.test(x)); // tempo and repeats come last
      add(p[0], at > 3 ? p[1] : '', p[at > 3 ? 2 : 1], p[at > 3 ? 3 : 2], unmix(p[at].slice(START.length)).replace(/Kcl/g, '| x').replace(/LZ/g, ' |').replace(/XyQ/g, '   '), n.length > 1 ? +n[n.length - 2] : 0);
    }
  }
  return out;
}

const QUALITY: Record<string, string> = {
  '': '', '^': 'maj7', '-': 'm', h: 'm7b5', h7: 'm7b5', h9: 'm9b5', o: 'dim', o7: 'dim7', '+': 'aug', '2': 'add9', '5': '5', sus: 'sus4', '-^': 'm(maj7)', '-69': 'm6/9', '69': '6/9', '-b6': 'maddb6', '7susadd3': '7sus4', '^7': 'maj7',
};
/** A chord the way we write it. What we can't read becomes its simplest form. */
export function chordFrom(root: string, quality: string, bass = ''): string {
  const q = QUALITY[quality] ?? quality.replace(/^-\^(\d+)/, 'm(maj$1)').replace(/^-/, 'm').replace(/^\^/, 'maj').replace(/^o/, 'dim').replace(/sus(?!\d)/, 'sus4').replace(/add3$/, '');
  const simple = /^m(?!aj)/.test(q) ? 'm' : /^\d/.test(q) ? '7' : '';
  const sym = [q, simple].map((x) => root + x).find((x) => chordOf(x)) ?? root;
  return sym + (bass ? `/${bass}` : '');
}

interface Written extends Marks { sig: Meter; section?: string; chords: { beat: number; sym: string }[] }
const NAMES: Record<string, string> = { i: 'Intro', v: 'Verse' };
const HOLD = ''; // a slash: the chord goes on

/** The bars as they are written. */
export function readMusic(music: string): Written[] {
  const bars: Written[] = [];
  let sig = meter(4, 4);
  let cells: (string | null)[] = [];
  let marks: Partial<Written> = {};
  let ending: number[] | undefined;
  let jump: Marks['jump'];
  let times = 2;
  let chord: [root: string, quality: string] | null = null;
  let two = false; // this bar and the next repeat the two before
  let copy = 0;
  let spaces = 0; // before the first chord of a bar

  const close = () => {
    const from = copy ? bars[bars.length - copy] : null;
    const again = two && !cells.length && spaces > 0;
    const lead = spaces;
    spaces = 0;
    if (!cells.length && !from && !again) return; // two bar lines next to each other, or only marks
    if (lead > 1 && lead + cells.length <= sig.num) cells = [...Array(lead).fill(null), ...cells];
    let chords: Written['chords'];
    if (from || again) chords = (from ?? bars[bars.length - 2]).chords;
    else {
      const n = cells.length === sig.num - 1 ? sig.num : cells.length; // the last blank is often left out
      const list = cells.flatMap((c, k) => (c == null || c === HOLD ? [] : [{ beat: (k * sig.num) / n, sym: c }]));
      const whole = list.map((c) => Math.round(c.beat));
      const fits = whole.every((x, k) => x < sig.num && (!k || x > whole[k - 1]));
      chords = list.map((c, k) => ({ sym: c.sym, beat: fits ? whole[k] : (Math.floor((k * sig.num * 2) / list.length)) / 2 }));
    }
    two = !!from && copy === 2 && !two;
    bars.push({ sig, chords, ...marks, ...(ending && { endings: ending }) });
    [cells, marks, copy] = [[], {}, 0];
  };
  const finish = () => { if (jump && bars.length) { bars[bars.length - 1].jump = jump; jump = undefined; } };

  const re = /\*(\w)|<([^>]*)>|T(\d\d)|N(\d)|\([^)]*\)|([A-GW])([b#]?)((?:\*[^*]*\*|sus|alt|add|dim|[+\-^hob#\d])*)(?:\/([A-G][b#]?))?|([|[\]{}Z])|([xrnpSQ ])/g;
  for (const m of music.matchAll(re)) {
    const [, section, note, time, nth, root, acc, quality, bass, line, sign] = m;
    if (section) { close(); marks.section = NAMES[section.toLowerCase()] ?? section; }
    else if (note != null) {
      const x = /(\d+)\s*x/i.exec(note);
      if (x) times = +x[1];
      else if (/^\W*fine/i.test(note)) marks.fine = true;
      else jump = readJump(note.replace(/^\*\d\d/, '')) ?? jump;
    } else if (time) { sig = time === '12' ? meter(12, 8) : meter(+time[0], +time[1]); }
    else if (nth) { close(); ending = [+nth || 2]; }
    else if (root) {
      if (root !== 'W') chord = [root + acc, quality.replace(/\*[^*]*\*/g, '')];
      if (chord) cells.push(chordFrom(chord[0], chord[1], bass));
    } else if (line) {
      close();
      if (line === '{') marks.start = true;
      if (line === '}' && bars.length) { bars[bars.length - 1].end = times; times = 2; }
      if (line !== '|') { ending = undefined; if (/[\]}Z]/.test(line)) finish(); }
    } else if (sign === ' ') { if (cells.length) cells.push(null); else spaces++; }
    else if (sign === 'x') copy = 1;
    else if (sign === 'r') copy = 2;
    else if (sign === 'n') cells.push('N.C.');
    else if (sign === 'p') cells.push(HOLD);
    else if (sign === 'S') marks.segno = true;
    else if (sign === 'Q') {
      // The first one says when to leave, the second one where the coda is.
      if (bars.some((b) => b.toCoda)) marks.coda = true;
      else marks.toCoda = cells.length ? 'after' : 'before';
    }
  }
  close();
  finish();
  return bars;
}

const FEELS: [RegExp, string, string][] = [
  [/gypsy|hot club|manouche/i, 'jazz', 'pompe'], [/bossa/i, 'latin', 'bossa'], [/samba|baiao|choro/i, 'latin', 'samba'], [/cha.?cha/i, 'latin', 'chacha'], [/bolero/i, 'latin', 'bolero'],
  [/12\/8|afro.*6|nanigo/i, 'latin', 'six'], [/salsa|son|mambo|songo|montuno|afro.?cuban|latin/i, 'latin', 'salsa'], [/blues.*slow|slow blues/i, 'blues', 'slow'], [/shuffle|blues/i, 'blues', 'texas'],
  [/ballad/i, 'jazz', 'ballad'], [/up.?tempo|fast/i, 'jazz', 'up'], [/even|ecm/i, 'jfusion', 'openroad'], [/fusion/i, 'jfusion', 'sixteen'], [/funk/i, 'funk', 'tight'], [/r ?(n|&) ?b|soul/i, 'soul', 'neosoul'],
  [/reggae|ska/i, 'reggae', 'rockers'], [/bluegrass/i, 'country', 'bluegrass'], [/country/i, 'country', 'honky'], [/rock/i, 'rock', 'classic'], [/pop|disco/i, 'pop', 'pianopop'], [/folk/i, 'country', 'folk'],
];
/** The band for a chart: the one its style asks for, or one that suits its meter. */
export function feelFor(style: string, m: Meter): [genre: string, feel: string] {
  if (m.num === 3) return /country|folk/i.test(style) ? ['country', 'cwaltz'] : /even|ecm/i.test(style) ? ['jfusion', 'openwaltz'] : ['jazz', 'waltz'];
  if (m.num === 5) return ['jazz', 'five'];
  if (m.num === 7) return ['fusion', 'seven'];
  if (m.num === 12) return /blues/i.test(style) ? ['blues', 'slow'] : ['latin', 'six'];
  const hit = FEELS.find(([re]) => re.test(style));
  return hit ? [hit[1], hit[2]] : ['jazz', 'medium'];
}

/** A chart as a song with a band. `feel`: "genre feel", or nothing for what the chart asks for. */
export function chartToSong(c: Chart, feel = '', rng: Rng = Math.random): Song {
  const written = readMusic(c.music);
  const list = unroll(written).map((i) => written[i]);
  if (!list.some((b) => b.chords.length)) throw new Error('there are no chords in this chart.');
  const count = new Map<Meter, number>();
  for (const b of list) count.set(b.sig, (count.get(b.sig) ?? 0) + 1);
  const main = [...count].sort((a, b) => b[1] - a[1])[0][0];
  const [genre, id] = feel ? feel.split(' ') : feelFor(c.style, main);
  const same = (a: Meter, b: Meter) => a.num === b.num && a.den === b.den;

  // Cut it into sections. The same chords under the same name are one section that comes back.
  const parts: { name: string; bars: Written[] }[] = [];
  list.forEach((b, i) => {
    if (!i || b.section) parts.push({ name: b.section ?? (list.some((x) => x.section) ? 'Start' : 'Song'), bars: [] });
    parts[parts.length - 1].bars.push(b);
  });
  const ticks = (b: Written) => barLen(b.sig);
  const beat = (b: Written) => ticks(b) / b.sig.num;
  let held = 'N.C.'; // what still sounds when a section begins without a chord
  const sections: Section[] = [];
  let form = '';
  for (const part of parts) {
    let at = 0;
    const chords: ChordAt[] = [];
    const spans = part.bars.map((b) => {
      for (const x of b.chords) chords.push({ at: at + Math.round(x.beat * beat(b)), sym: x.sym });
      const span = { at, len: ticks(b), meter: b.sig };
      at += span.len;
      return span;
    });
    if (chords[0]?.at !== 0) chords.unshift({ at: 0, sym: held });
    held = chords[chords.length - 1].sym;
    const text = chordsToText(chords, spans);
    let s = sections.find((x) => x.name === part.name && x.chords === text);
    if (!s) sections.push((s = { id: String.fromCharCode(65 + sections.length), name: part.name, chords: text, once: true }));
    form += s.id;
  }
  const base = rollPlan({ genre, feel: id }, rng);
  const plan: BackingPlan = { ...base, key: c.key, scale: c.scale, bpm: c.bpm || base.bpm, meter: [main.num, main.den], groups: undefined, sections, form, times: 1, plan: 'stay', build: false, shape: list.every((b) => same(b.sig, main)), ends: false };
  const done = (s: Song): Song => ({ ...s, title: c.title, ...(c.composer && { credit: c.composer }) });
  if (list.every((b) => same(b.sig, main))) {
    // Short tunes are over before you know it, so go round a few times.
    const secs = (list.length * barLen(main) * 60) / 480 / plan.bpm;
    return done(makeBacking({ ...plan, times: Math.max(1, Math.min(6, Math.round(150 / secs))) }));
  }

  // The meter changes: one long chord pattern, and the band follows the meters of the song.
  const s = makeBacking({ ...plan, form: 'A', sections: [{ id: 'A', name: 'Song', chords: 'C' }] });
  let at = 0;
  const chords: ChordAt[] = [];
  s.meters = [];
  list.forEach((b, bar) => {
    if (!bar || !same(b.sig, list[bar - 1].sig)) s.meters.push({ bar, meter: b.sig });
    for (const x of b.chords) chords.push({ at: at + Math.round(x.beat * beat(b)), sym: x.sym });
    at += ticks(b);
  });
  let bar = 0;
  s.sections = parts.map((p) => { const x = { bar, name: p.name }; bar += p.bars.length; return x; });
  s.bars = list.length;
  for (const t of s.tracks) t.clips = t.clips.slice(0, 1).map((x) => ({ ...x, at: 0, dur: at }));
  for (const [k, p] of Object.entries(s.patterns)) if (p.type === 'chords') s.patterns[k] = { ...p, len: at, chords };
  return done(s);
}
export const feelLabel = (c: Chart) => { const w = readMusic(c.music); const [genre, feel] = feelFor(c.style, w[0]?.sig ?? meter(4, 4)); return feelOf({ genre, feel }).feel.label; };
