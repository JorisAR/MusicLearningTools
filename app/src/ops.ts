// Edits shared by the views. All go through edit(), so they can be undone.
import { edit, song, compiled, selectClip, selectedTrack, say } from './state';
import { barAt } from './compile';
import { newId, newTrack, type ChordAt, type Pattern, type Song, type Track, type Voicing } from './model';
import { INSTRUMENTS, instrumentLabel, isBass, isKit } from './audio';
import { textToChords, type BarSpan } from './chordtext';
import { colorOf, makeChords, newSeed, pick, type Color } from './harmony';
import { BASS_STYLES, COMP_RHYTHMS, DRUM_STYLES } from './groove';
import { makeBeat, makeLine, type IdeaBar, type IdeaKind } from './ideas';

export type PatternType = Pattern['type'];

export const usesOf = (s: Song, pattern: string) => s.tracks.reduce((n, t) => n + t.clips.filter((c) => c.pattern === pattern).length, 0);

/** Drop patterns no clip uses any more. */
function prune(s: Song) {
  for (const id of Object.keys(s.patterns)) if (!usesOf(s, id)) delete s.patterns[id];
}

export function addTrack(instrument: string) {
  const id = newId();
  edit((s) => {
    const used = new Set(s.tracks.map((t) => t.color));
    const color = [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !used.has(c)) ?? s.tracks.length % 8;
    s.tracks.push(newTrack({ id, name: instrumentLabel(instrument), instrument, kind: isKit(instrument) ? 'drums' : 'pitched', color }));
  });
  selectClip(null);
  selectedTrack.value = id;
}

/** The track a new follower should listen to: the nearest one with chords, else any other pitched track. */
export function guessSource(s: Song, t: Track): string | null {
  const others = s.tracks.filter((x) => x.id !== t.id && x.kind === 'pitched' && x.clips.length);
  return (others.find((x) => x.clips.some((c) => s.patterns[c.pattern].type === 'chords')) ?? others[0])?.id ?? null;
}

/** Room for a new clip at a tick: up to the next clip, at most `want`. */
function room(t: Track, at: number, want: number) {
  const next = t.clips.filter((c) => c.at > at).reduce((m, c) => Math.min(m, c.at), Infinity);
  return Math.min(want, next - at);
}

/** The bars from a tick on, measured from there. Past the end of the song the last bar repeats. */
export function spansFrom(at: number): (i: number) => BarSpan & { key: string; scale: string } {
  const { bars } = compiled.value;
  const first = barAt(bars, at);
  const last = bars[bars.length - 1];
  return (i) => {
    const b = bars[first.index + i];
    const { meter, key, scale, len } = b ?? last;
    return { at: (b ? b.tick : last.tick + (first.index + i - last.index) * len) - first.tick, len, meter, key, scale };
  };
}
function barsIn(at: number, len: number): IdeaBar[] {
  const f = spansFrom(at);
  const out: IdeaBar[] = [];
  for (let i = 0; f(i).at < len; i++) out.push(f(i));
  return out;
}
const isGuitar = (instrument: string) => /guitar|nylon|steel|banjo/i.test(instrument);
const voicingFor = (instrument: string): Voicing => (/crunch|drive|mute/i.test(instrument) ? 'power' : isGuitar(instrument) ? 'guitar' : 'rh');

/** Chords made up for a stretch of the song, as rich as the ones it already has. */
export function madeChords(at: number, len: number, like?: string): ChordAt[] {
  const bars = barsIn(at, len);
  const near = like ?? compiled.value.chords.slice(0, 16).map((c) => c.sym).join(' ');
  const color: Color = near ? colorOf(near) : pick(['triad', 'add', 'seventh', 'ninth']);
  return textToChords(makeChords({ key: bars[0].key, scale: bars[0].scale, color, bars: bars.length }), (i) => bars[i]).chords.filter((c) => c.at < len);
}
export type Idea = IdeaKind | 'beat';
function madeNotes(idea: Idea, t: Track, at: number, len: number) {
  const bars = barsIn(at, len);
  if (idea === 'beat') return makeBeat(bars, pick(Object.keys(DRUM_STYLES)), newSeed()).filter((n) => n.at < len);
  const chords = compiled.value.chords.filter((c) => c.end > at && c.tick < at + len).map((c) => ({ ...c, tick: c.tick - at, end: c.end - at }));
  return makeLine(idea, bars, chords, isBass(t.instrument) ? [28, 50] : isGuitar(t.instrument) ? (idea === 'riff' ? [40, 64] : [55, 79]) : idea === 'riff' ? [48, 72] : [60, 84]).filter((n) => n.at < len);
}
/** Replace a notes pattern with something new. */
export function rewrite(clipId: string, idea: Idea) {
  edit((s) => {
    for (const t of s.tracks) for (const c of t.clips) if (c.id === clipId) {
      const p = s.patterns[c.pattern];
      if (p.type !== 'notes') continue;
      const before = JSON.stringify(p.notes);
      // In a very short meter a roll can come out the same, and then the dice seem broken.
      for (let i = 0; i < 20 && JSON.stringify(p.notes) === before; i++) p.notes = madeNotes(idea, t, c.at, p.len);
    }
  });
}

/** Another player for the whole song: drums or bass if they're missing, else something that isn't there yet. */
export function addPlayer() {
  const now = song.value;
  const len = compiled.value.length;
  const source = guessSource(now, { id: '' } as Track);
  const drums = !now.tracks.some((t) => t.kind === 'drums');
  if (!drums && !source) return say('Add some chords first, so a new player has something to follow.');
  const bass = !drums && !now.tracks.some((t) => isBass(t.instrument));
  const free = INSTRUMENTS.flatMap((g) => g.ids).filter((i) => !isBass(i) && !now.tracks.some((t) => t.instrument === i));
  const instrument = drums ? 'drums' : bass ? pick(['bass', 'fingerBass', 'synthBass']) : pick(free.length ? free : ['piano']);
  const id = newId();
  const track = newId();
  edit((s) => {
    const used = new Set(s.tracks.map((t) => t.color));
    s.patterns[id] = drums
      ? { id, type: 'beat', name: 'Beat', len, style: pick(Object.keys(DRUM_STYLES)), meter: null, seed: newSeed() }
      : { id, type: 'follow', name: `${instrumentLabel(instrument)} part`, len, harmony: source, rhythmFrom: null, octave: 0, seed: newSeed(), ...(bass ? { role: 'bass', style: pick(Object.keys(BASS_STYLES)), voicing: 'piano' } : { ...compFor(), voicing: voicingFor(instrument) }) };
    s.tracks.push(newTrack({ id: track, name: instrumentLabel(instrument), instrument, kind: drums ? 'drums' : 'pitched', volume: drums || bass ? 0.75 : 0.4, color: [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !used.has(c)) ?? s.tracks.length % 8, clips: [{ id: newId(), at: 0, dur: len, pattern: id }] }));
  });
  selectClip(song.value.tracks[song.value.tracks.length - 1].clips[0].id);
  say(`${instrumentLabel(instrument)} joined in.`);
}
const compFor = () => { const style = pick(Object.keys(COMP_RHYTHMS)); return { role: style.startsWith('arp') ? 'arp' as const : 'chords' as const, style }; };

/** Every generated part keeps its style and plays it another way. */
export function revary() {
  edit((s) => { for (const p of Object.values(s.patterns)) if (p.type !== 'notes') p.seed = newSeed(); });
}
/** New chords in every chord pattern. Followers move along. */
export function rechord() {
  edit((s) => {
    const done = new Set<string>();
    for (const t of s.tracks) for (const c of t.clips) {
      const p = s.patterns[c.pattern];
      if (p.type !== 'chords' || done.has(p.id)) continue;
      done.add(p.id);
      p.chords = madeChords(c.at, p.len, p.chords.map((x) => x.sym).join(' '));
    }
  });
}

export function addPattern(trackId: string, at: number, type: PatternType, idea?: Idea | 'made') {
  const clip = newId();
  edit((s) => {
    const t = s.tracks.find((x) => x.id === trackId)!;
    const { bars } = compiled.value;
    const i = barAt(bars, at).index;
    const four = bars.slice(i, i + 4).reduce((n, b) => n + b.len, 0);
    const id = newId();
    const base = { id, len: four };
    const n = Object.keys(s.patterns).length + 1;
    if (type === 'notes') s.patterns[id] = { ...base, type, name: `Notes ${n}`, len: idea === 'melody' ? four : Math.min(four, bars[i].len * 2), notes: idea && idea !== 'made' ? madeNotes(idea, t, at, idea === 'melody' ? four : Math.min(four, bars[i].len * 2)) : [] };
    else if (type === 'chords') {
      const b = bars.slice(i, i + 4);
      const syms = b[0].scale === 'minor' ? ['i', 'VI', 'III', 'VII'] : ['I', 'V', 'vi', 'IV'];
      s.patterns[id] = { ...base, type, name: `Chords ${n}`, chords: idea ? madeChords(at, four) : syms.slice(0, b.length).map((r, k) => ({ at: b[k].tick - bars[i].tick, sym: roman(b[0].key, r) })), voicing: isGuitar(t.instrument) ? 'guitar' : 'piano', rhythm: idea ? pick(Object.keys(COMP_RHYTHMS)) : 'sustain', ...(idea && { seed: newSeed() }) };
    } else if (type === 'beat') s.patterns[id] = { ...base, type, name: `Beat ${n}`, style: idea ? pick(Object.keys(DRUM_STYLES)) : 'rock', meter: null, ...(idea && { seed: newSeed() }) };
    else {
      const bass = isBass(t.instrument);
      s.patterns[id] = {
        ...base, type, name: `Follow ${n}`, harmony: guessSource(s, t), rhythmFrom: null, role: bass ? 'bass' : 'chords', style: bass ? 'root5' : 'offbeat', voicing: voicingFor(t.instrument), octave: 0,
        ...(idea && { seed: newSeed(), ...(bass ? { style: pick(Object.keys(BASS_STYLES)) } : compFor()) }),
      };
    }
    t.clips.push({ id: clip, at, dur: room(t, at, four), pattern: id });
  });
  selectClip(clip);
}

const DEG: Record<string, number> = { I: 0, V: 7, vi: 9, IV: 5, i: 0, VI: 8, III: 3, VII: 10 };
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const roman = (key: string, r: string) => NAMES[(NAMES.indexOf(key.replace('C#', 'Db').replace('G#', 'Ab')) + DEG[r] + 12) % 12] + (r === r.toLowerCase() ? 'm' : '');

export function placePattern(trackId: string, at: number, pattern: string) {
  const id = newId();
  edit((s) => {
    const t = s.tracks.find((x) => x.id === trackId)!;
    t.clips.push({ id, at, dur: room(t, at, s.patterns[pattern].len), pattern });
  });
  selectClip(id);
}

export function deleteClip(id: string) {
  edit((s) => { for (const t of s.tracks) t.clips = t.clips.filter((c) => c.id !== id); prune(s); });
  selectClip(null);
}

/** Put a copy right after the clip. It shares the pattern, so editing one changes both. */
export function repeatClip(id: string) {
  const copy = newId();
  edit((s) => {
    for (const t of s.tracks) {
      const c = t.clips.find((x) => x.id === id);
      if (!c) continue;
      let at = c.at + c.dur;
      for (const x of [...t.clips].sort((a, b) => a.at - b.at)) if (x.at < at + c.dur && x.at + x.dur > at) at = x.at + x.dur;
      t.clips.push({ ...c, id: copy, at });
    }
  });
  selectClip(copy);
}

export function splitClip(id: string, tick: number) {
  const right = newId();
  let done = false;
  edit((s) => {
    for (const t of s.tracks) {
      const c = t.clips.find((x) => x.id === id);
      if (!c || tick <= c.at + 60 || tick >= c.at + c.dur - 60) continue;
      const cut = tick - c.at;
      const p = s.patterns[c.pattern];
      // Patterns that keep their own time need a second half that starts at the cut.
      if (p.type === 'notes' || p.type === 'chords' || (p.type === 'beat' && p.meter)) {
        const phase = cut % p.len;
        if (phase && p.type !== 'beat') {
          const pid = newId();
          const wrap = <T extends { at: number }>(list: T[]) => list.map((x) => ({ ...x, at: (x.at - phase + p.len) % p.len })).sort((a, b) => a.at - b.at);
          s.patterns[pid] = p.type === 'notes' ? { ...p, id: pid, name: `${p.name} (2)`, notes: wrap(p.notes) } : { ...p, id: pid, name: `${p.name} (2)`, chords: wrap(p.chords) };
          t.clips.push({ id: right, at: tick, dur: c.dur - cut, pattern: pid });
        } else t.clips.push({ id: right, at: tick, dur: c.dur - cut, pattern: c.pattern });
      } else t.clips.push({ id: right, at: tick, dur: c.dur - cut, pattern: c.pattern });
      c.dur = cut;
      done = true;
    }
  });
  if (done) selectClip(right);
  else say('Move the playhead inside the clip first.');
}

/** Give this clip its own copy of the pattern. */
export function makeUnique(clipId: string) {
  edit((s) => {
    for (const t of s.tracks) for (const c of t.clips) if (c.id === clipId) {
      const id = newId();
      s.patterns[id] = { ...structuredClone(s.patterns[c.pattern]), id, name: `${s.patterns[c.pattern].name} copy` };
      c.pattern = id;
    }
  });
}

/** Turn a generated clip into plain notes. Other clips of the same pattern keep generating. */
export function freeze(clipId: string) {
  const c = compiled.value;
  edit((s) => {
    s.tracks.forEach((t, ti) => {
      for (const clip of t.clips) if (clip.id === clipId) {
        const id = newId();
        s.patterns[id] = {
          id, type: 'notes', name: `${s.patterns[clip.pattern].name} (notes)`, len: clip.dur,
          notes: c.byTrack[ti].filter((n) => n.clip === clipId).map((n) => ({ at: n.tick - clip.at, dur: n.dur, pitch: n.pitch, vel: n.vel })),
        };
        clip.pattern = id;
      }
    });
    prune(s);
  });
}

export function deleteTrack(id: string) {
  edit((s) => { s.tracks = s.tracks.filter((t) => t.id !== id); prune(s); });
  selectClip(null);
  selectedTrack.value = song.value.tracks[0]?.id ?? null;
}
