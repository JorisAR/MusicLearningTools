// Chord finder and scale explorer. Inside a song they follow the chord under the playhead.
import { useEffect, useRef, useState } from 'preact/hooks';
import { keysWith, moveChord, moveScale, relatedChords, relatedScales, sameNotes, type ScaleRef } from '../related';
import { Dice, Field, IconButton, Seg, Select, TextInput, Toggle } from '../ui/bits';
import { FRETS, Keys, Neck } from '../ui/instruments';
import { hear } from '../views/pattern';
import { nowChord, nowBar, song, tick, edit, currentClip, selectClip, pref, say } from '../state';
import { chordOf, detect, guitarOptions, prefersFlats } from '../compile';
import { preview } from '../audio';
import { pick as draw } from '../harmony';
import { chordDiagram } from '@engine/ui/chord-diagram.js';
import { findVoicings, noteNameFor } from '@engine/lib/chords.js';
import { chordScale } from '@engine/lib/chordscale.js';
import { pianoVoicing } from '@engine/lib/piano.js';
import { SCALES, SCALE_GROUPS, KEYS, spellScale, pitchClass, pretty } from '@engine/lib/theory.js';
import { allShapeInstances, inInstance, perString, shapeLabel } from '@engine/lib/guitar.js';

const lastChord = pref('chord', 'Cmaj9');

export function Chords({ inSong }: { inSong?: boolean }) {
  const [way, setWay] = useState<'name' | 'notes'>('name');
  const [follow, setFollow] = useState(!!inSong);
  const [picked, setPicked] = useState<number[]>([]);
  const [bad, setBad] = useState('');
  const sym = follow && nowChord.value ? nowChord.value.sym : lastChord.value;
  const chord = chordOf(sym);
  const related = relatedChords(sym);
  const keys = keysWith(sym);
  const names = way === 'notes' ? found(picked) : [];
  const type = (v: string) => {
    if (!chordOf(v)) return setBad(v);
    setBad('');
    setFollow(false);
    lastChord.value = v;
    hear(v);
  };
  return (
    <div class="stack">
      <Seg label="Find a chord by" value={way} options={[['name', 'Name to shape'], ['notes', 'Notes to name']]} onChange={setWay} />
      {way === 'notes' ? (
        <>
          <p class="hint">Tap the notes you’re playing.</p>
          <Keys from={48} to={76} mark={(m) => (picked.includes(m) ? { color: 'var(--accent)' } : null)} onTap={(m) => { preview('piano', [m], 0.8); setPicked(picked.includes(m) ? picked.filter((x) => x !== m) : [...picked, m]); }} />
          {names.length > 0 && <div class="big-chord">{pretty(names[0])}</div>}
          <div class="row">
            {names.length > 0 && <button type="button" class="btn small main" onClick={() => { type(names[0]); setWay('name'); }}>See its shapes</button>}
            {picked.length > 0 && <><button type="button" class="btn small" onClick={() => preview('piano', picked, 1.2)}>Play</button><button type="button" class="btn small quiet" onClick={() => setPicked([])}>Clear</button></>}
          </div>
        </>
      ) : (
        <>
          <Field label="Chord">
            <TextInput key={sym} label="Chord name" value={sym} onCommit={type} />
            <Dice label="Any chord" onClick={() => type(draw(KEYS as string[]) + draw(['', 'm', '7', 'maj7', 'm7', 'm9', 'maj9', '9', '13', '6', 'm6', 'add9', 'sus4', '7sus4', 'dim7', 'm7b5', '7#9', '7b9', 'maj7#11', 'm(maj7)']))} />
            {inSong && <Toggle on={follow} onChange={setFollow}>Follow the song</Toggle>}
          </Field>
          {bad && <p class="bad" role="alert">I don’t know the chord {bad}. Try something like Dm9, F#m7b5 or C/E.</p>}
          {chord && (
            <>
              <div class="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div class="big-chord">{pretty(chord.symbol)}</div>
                  <p class="hint">{chord.tones.map((t: any) => pretty(t.name)).join('  ')}</p>
                </div>
                <div class="row">
                  <button type="button" class="btn small" onClick={() => hear(sym)}>Play</button>
                  {inSong && <button type="button" class="btn small quiet" onClick={() => insert(sym)}>Put at playhead</button>}
                </div>
              </div>
              <Move onMove={(by) => type(moveChord(sym, by))} />
              <PianoShape chord={chord} />
              {related.length > 0 && <Field label="Related">{related.map((r) => <button type="button" key={r.label} class="btn small" onClick={() => type(r.to)}><span class="hint">{r.label}</span>{pretty(r.to)}</button>)}</Field>}
              {keys.length > 0 && <Field label="In these keys"><p class="hint">{keys.map((k) => `${pretty(k.key)} major (${k.degree})`).join(', ')}</p></Field>}
              <Field label="On a saxophone or trumpet"><p class="hint">Alto reads {pretty(moveChord(sym, 9))}. Tenor and trumpet read {pretty(moveChord(sym, 2))}.</p></Field>
              <Field label="On guitar"><Voicings sym={sym} chord={chord} /></Field>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Up or down by a half step, or by any interval. */
function Move({ onMove }: { onMove: (by: number) => void }) {
  return (
    <div class="row">
      <span class="field-label">Transpose</span>
      <IconButton icon="minus" label="Half step down" onClick={() => onMove(-1)} />
      <IconButton icon="plus" label="Half step up" onClick={() => onMove(1)} />
      <Select label="Transpose by an interval" value="" options={[['', 'By…'], ['2', 'Whole step up'], ['-2', 'Whole step down'], ['3', 'Minor third up'], ['-3', 'Minor third down'], ['4', 'Major third up'], ['5', 'Fourth up'], ['7', 'Fifth up'], ['6', 'Tritone']]} onChange={(v) => v && onMove(+v)} />
    </div>
  );
}

function found(notes: number[]): string[] {
  if (notes.length < 2) return [];
  const n = detect(notes.map((m) => m % 12), Math.min(...notes) % 12, prefersFlats(nowBar.value));
  return n ? [n] : [];
}

function PianoShape({ chord }: { chord: any }) {
  const v = pianoVoicing(chord, null);
  const on = new Set<number>([...v.lh, ...v.rh].map((m) => (m < 48 ? m + 12 : m)));
  return <Keys from={43} to={79} mark={(m) => (on.has(m) ? { label: pretty(noteNameFor(chord, m % 12)), color: m % 12 === chord.rootPc ? 'var(--accent)' : 'var(--cool)' } : null)} />;
}

function Voicings({ sym, chord }: { sym: string; chord: any }) {
  const [n, setN] = useState(8);
  useEffect(() => setN(8), [sym]);
  const list = n > 24 ? findVoicings(chord, { bass: 'any', allowOpen: true }) : guitarOptions(sym);
  return (
    <>
      <div class="voicings" style={{ width: '100%' }}>
        {list.slice(0, n).map((v: any) => (
          <button type="button" class="voicing" key={v.key} aria-label={`Play frets ${v.frets.map((f: number) => (f < 0 ? 'x' : f)).join(' ')}`} onClick={() => preview('steel', v.notes.map((x: any) => x.midi), 1.6, 0.03)}><Diagram v={v} chord={chord} /></button>
        ))}
      </div>
      {!list.length && <p class="hint">No playable shape found on a standard-tuned guitar.</p>}
      {list.length > n && <button type="button" class="btn small quiet" onClick={() => setN(n + 16)}>More shapes</button>}
    </>
  );
}
function Diagram({ v, chord }: { v: any; chord: any }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { ref.current!.replaceChildren(chordDiagram(v, chord)); }, [v, chord]);
  return <span ref={ref} style={{ width: '100%', display: 'grid', placeItems: 'center' }} />;
}

/** Put a chord on the beat under the playhead, in the selected or nearest chord pattern. */
function insert(sym: string) {
  const s = song.value;
  const t = tick.value;
  const covers = (c: { at: number; dur: number }) => t >= c.at && t < c.at + c.dur;
  const isChords = (id: string) => s.patterns[id].type === 'chords';
  const sel = currentClip.value;
  const clip = sel && covers(sel.clip) && isChords(sel.clip.pattern) ? sel.clip : s.tracks.flatMap((x) => x.clips).find((c) => covers(c) && isChords(c.pattern));
  if (!clip) return say('There is no chord pattern at the playhead. Add one in Arrange first.');
  const b = nowBar.value;
  const beat = 1920 / b.meter.den;
  const at = b.tick + Math.floor((t - b.tick) / beat) * beat;
  edit((d) => {
    const p = d.patterns[clip.pattern];
    if (p.type !== 'chords') return;
    const local = Math.max(0, at - clip.at) % p.len;
    p.chords = [...p.chords.filter((c) => Math.abs(c.at - local) >= beat / 2), { at: local, sym }].sort((x, y) => x.at - y.at);
  });
  selectClip(clip.id);
  say(`${pretty(sym)} is now in bar ${b.index + 1}.`);
}

// --- scales ------------------------------------------------------------------------------------

const key = pref('scaleKey', 'A');
const scale = pref('scaleId', 'minorPentatonic');
const layout = pref<'shapes' | 'per' | 'string'>('scaleLayout', 'shapes');
const labels = pref<'notes' | 'steps'>('scaleLabels', 'steps');

const OPEN = [40, 45, 50, 55, 59, 64];
let timers: number[] = [];
export function Scales({ inSong }: { inSong?: boolean }) {
  const [follow, setFollow] = useState(!!inSong);
  const [shape, setShape] = useState('all');
  const [start, setStart] = useState(0); // the scale step a per-string shape starts on
  const [string, setString] = useState(0);
  const [arp, setArp] = useState(false);
  const now = nowChord.value;
  const from = follow && now?.scale ? now.scale : null;
  const root: string = from ? from.root : key.value;
  const id: string = from ? from.scale : scale.value;
  const sc = SCALES[id];
  const map: Map<number, { name: string; degree: string }> = spellScale(root, id);
  const rootPc = pitchClass(root);
  const shapes: any[] = allShapeInstances(rootPc, sc.family, 15);
  const chosen = shapes.filter((x) => x.id === shape);
  // Two on each string for pentatonics, which gives the usual boxes. Three for everything else.
  const count = sc.intervals.length < 6 ? 2 : 3;
  const step = start % sc.intervals.length;
  const run: { s: number; f: number; midi: number }[] = layout.value === 'per' ? perString(rootPc, sc.intervals, step, count) : [];
  const cells = new Set(run.map((n) => `${n.s}:${n.f}`));
  const low = rootPc + 12 * Math.ceil((OPEN[string] - rootPc) / 12); // the first root on the string
  const lit = (s: number, f: number) => layout.value === 'per' ? cells.has(`${s}:${f}`) : layout.value === 'string' ? s === string : !chosen.length || chosen.some((i) => inInstance(i, s, f));
  const focus = run.length ? Math.min(...run.map((n) => n.f)) : layout.value === 'shapes' && chosen.length ? chosen[0].min : undefined;
  // The chord inside the scale: the one playing, or the one built on the scale's root.
  const step1 = (...semis: number[]) => semis.find((x) => sc.intervals.includes(x));
  const home = [0, step1(4, 3), step1(7, 6, 8), step1(11, 10, 9)].filter((x): x is number => x != null).map((x) => (rootPc + x) % 12);
  const tones = new Set<number>(from && now ? now.chord.tones.map((t: any) => t.pc) : home);
  const mark = (pc: number) => {
    const n = map.get(pc);
    if (!n) return null;
    const signature = sc.signature.includes(n.degree);
    return { label: pretty(labels.value === 'notes' ? n.name : n.degree), color: pc === rootPc ? 'var(--accent)' : signature ? 'var(--bad)' : 'var(--cool)' };
  };
  const pick = (k: string, v: string) => { setFollow(false); key.value = k; scale.value = v; };
  const play = () => {
    const once = [...sc.intervals, 12] as number[];
    const [voice, all] = layout.value === 'per' ? ['cleanGuitar', run.map((n) => n.midi)] as const
      : layout.value === 'string' ? ['cleanGuitar', once.map((i) => low + i)] as const
      : ['piano', once.map((i) => 48 + rootPc + i)] as const;
    const notes = arp ? all.filter((m) => tones.has(m % 12)) : all;
    timers.forEach(clearTimeout);
    timers = notes.map((m, k) => window.setTimeout(() => preview(voice, [m], 0.4), k * 230));
  };
  const here: ScaleRef = { root, id };
  const go = (s: ScaleRef) => pick(s.root, s.id);
  const related = relatedScales(here);
  const same = sameNotes(here).filter((x) => !related.some((r) => r.to.root === x.root && r.to.id === x.id));
  const title = (s: ScaleRef) => `${pretty(s.root)} ${SCALES[s.id].name.toLowerCase()}`;
  const fits = now && inSong ? options(now.chord) : [];
  return (
    <div class="stack">
      <div class="row">
        <Select label="Root" value={root} options={[...new Set([...KEYS, root])].map((k: string) => [k, pretty(k)])} onChange={(v) => pick(v, id)} />
        <Select label="Scale" value={id} options={SCALE_GROUPS.map((g: any) => ({ group: g.label, items: g.ids.map((i: string) => [i, SCALES[i].name]) }))} onChange={(v) => pick(root, v)} />
        <Dice label="Any scale" onClick={() => pick(draw(KEYS as string[]), draw(Object.keys(SCALES).filter((x) => x !== id)))} />
        {inSong && <Toggle on={follow} onChange={setFollow}>Follow the song</Toggle>}
        <button type="button" class="btn small" onClick={play}>Play</button>
      </div>
      <div>
        <h3>{pretty(root)} {sc.name}</h3>
        <p class="hint">{sc.mood}</p>
      </div>
      <Move onMove={(by) => go(moveScale(here, by))} />
      {fits.length > 0 && (
        <Field label={`Fits ${pretty(now!.sym)}`}>
          {fits.map((f) => <button type="button" key={f} class="btn small" onClick={() => pick(now!.chord.root, f)}>{SCALES[f].name}</button>)}
        </Field>
      )}
      <Neck focus={focus} frets={Math.max(FRETS, ...run.map((n) => n.f))} mark={(s, f, m) => { const k = mark(m % 12); return k && { ...k, faint: !lit(s, f) || (arp && !tones.has(m % 12)) }; }} />
      <Field label="On the neck" hint={layout.value === 'per' ? `${count === 2 ? 'Two' : 'Three'} notes on every string, starting on this step of the scale.` : undefined}>
        <Seg label="Layout" value={layout.value} options={[['shapes', 'Shapes'], ['per', count === 2 ? 'Two per string' : 'Three per string'], ['string', 'One string']]} onChange={(v) => (layout.value = v)} />
        {layout.value === 'per' && <Seg label="Starts on" value={String(step)} options={[...map.values()].map((n, i) => [String(i), pretty(labels.value === 'notes' ? n.name : n.degree)] as [string, string])} onChange={(v) => setStart(+v)} />}
        {layout.value === 'string' && <Seg label="String" value={String(string)} options={['E', 'A', 'D', 'G', 'B', 'e'].map((x, i) => [String(i), x] as [string, string])} onChange={(v) => setString(+v)} />}
        {layout.value === 'shapes' && <Seg label="Position" value={shape} options={[['all', 'All'], ...['C', 'A', 'G', 'E', 'D'].map((x) => [x, `${shapeLabel(x, sc.family)}`] as [string, string])]} onChange={setShape} />}
        <Toggle on={arp} onChange={setArp}>Chord notes only</Toggle>
        <Seg label="Labels" value={labels.value} options={[['steps', 'Steps'], ['notes', 'Notes']]} onChange={(v) => (labels.value = v)} />
      </Field>
      <Keys from={48} to={76} mark={(m) => mark(m % 12)} onTap={(m) => preview('piano', [m], 0.6)} />
      {related.length > 0 && <Field label="Related">{related.map((r) => <button type="button" key={r.label} class="btn small" onClick={() => go(r.to)}><span class="hint">{r.label}</span>{title(r.to)}</button>)}</Field>}
      {same.length > 0 && <Field label="Same notes, other home">{same.map((s) => <button type="button" key={s.root + s.id} class="btn small quiet" onClick={() => go(s)}>{title(s)}</button>)}</Field>}
      <Field label="On a saxophone or trumpet"><p class="hint">Alto reads {title(moveScale(here, 9))}. Tenor and trumpet read {title(moveScale(here, 2))}.</p></Field>
    </div>
  );
}

/** Scales that contain every note of a chord, the suggested one first. */
function options(chord: any): string[] {
  const first = chordScale(chord, nowBar.value.key, nowBar.value.scale).scale;
  const rel = chord.tones.map((t: any) => (t.pc - chord.rootPc + 12) % 12);
  const all = Object.keys(SCALES).filter((id) => rel.every((r: number) => SCALES[id].intervals.includes(r)));
  return [first, ...all.filter((x) => x !== first)].slice(0, 6);
}
