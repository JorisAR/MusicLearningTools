// Settings for the selected clip's pattern. Shown in Arrange (side panel) and Edit.
import { useState } from 'preact/hooks';
import { Dice, Field, Icon, IconButton, Seg, Select, Stepper, TextInput, Toggle } from '../ui/bits';
import { song, compiled, currentClip, edit, tick, seekTick, selectClip } from '../state';
import { deleteClip, repeatClip, splitClip, makeUnique, freeze, usesOf, spansFrom, madeChords, rewrite } from '../ops';
import { barAt, guitarOptions, chordOf } from '../compile';
import { textToChords, chordsToText, type BarSpan } from '../chordtext';
import { rangeOf } from '../players';
import { meter, barLen, type Level, type Pattern, type Voicing } from '../model';
import { DRUM_STYLES, BASS_STYLES, COMP_RHYTHMS } from '../groove';
import { PROGRESSIONS, realize } from '@engine/lib/chords.js';
import { pianoVoicing } from '@engine/lib/piano.js';
import { preview } from '../audio';
import { PROGRESSIONS as FORMS, newSeed, pick, progressionText } from '../harmony';

const TYPE = { notes: 'Notes', chords: 'Chords', beat: 'Beat', follow: 'Follower' };
const rhythms = Object.entries(COMP_RHYTHMS);
const strums = rhythms.filter(([k]) => !k.startsWith('arp'));
const VOICINGS: [Voicing, string][] = [['piano', 'Two hands'], ['rh', 'Right hand'], ['guitar', 'Guitar chords'], ['power', 'Power chords'], ['shell', 'Three notes']];

/** Change the selected clip's pattern. */
export function change(fn: (p: any) => void, key = '') {
  const id = currentClip.value?.pattern.id;
  if (id) edit((s) => fn(s.patterns[id]), key && `${key}:${id}`);
}

export function PatternPanel({ onEdit }: { onEdit?: () => void }) {
  const cur = currentClip.value;
  if (!cur) return <p class="hint">Select a pattern to change it, or tap an empty spot in a track to add one.</p>;
  const { clip, pattern: p, track } = cur;
  const uses = usesOf(song.value, p.id);
  const bars = compiled.value.bars;
  const from = barAt(bars, clip.at).index + 1;
  const to = barAt(bars, clip.at + clip.dur - 1).index + 1;
  return (
    <div class="stack">
      <div>
        <TextInput key={p.id} label="Pattern name" value={p.name} onCommit={(v) => change((d) => { d.name = v; })} />
        <p class="hint" style={{ marginTop: '6px' }}>{TYPE[p.type]} on {track.name}, {from === to ? `bar ${from}` : `bars ${from} to ${to}`}</p>
      </div>
      <div class="row">
        {onEdit && <button type="button" class="btn small main" onClick={onEdit}>Edit</button>}
        <IconButton icon="copy" label="Repeat after this" onClick={() => repeatClip(clip.id)} />
        <button type="button" class="btn small quiet" onClick={() => splitClip(clip.id, Math.round(tick.value))}>Split at playhead</button>
        <IconButton icon="trash" label="Delete clip" onClick={() => deleteClip(clip.id)} />
      </div>
      {uses > 1 && (
        <div class="notice" style={{ borderRadius: '10px' }}>Used in {uses} places. Changes apply to all of them.
          <button type="button" class="btn small quiet" onClick={() => makeUnique(clip.id)}>Make this one separate</button>
        </div>
      )}
      <PatternSettings p={p} />
      {p.type !== 'notes' && (
        <Field label="Playing here" hint="Only this clip. Light leaves things out and plays softer.">
          <Seg label="How much the player does in this clip" value={String(clip.level ?? 1)} options={[['0', 'Light'], ['1', 'Normal'], ['2', 'Full']]} onChange={(v) => edit((s) => { const c = s.tracks.flatMap((t) => t.clips).find((x) => x.id === clip.id); if (!c) return; if (v === '1') delete c.level; else c.level = +v as Level; })} />
        </Field>
      )}
      {p.type !== 'notes' && (
        <Field label="Edit note by note" hint="It stops following and updating once it’s converted.">
          <button type="button" class="btn small quiet" onClick={() => freeze(clip.id)}>Convert to notes</button>
        </Field>
      )}
    </div>
  );
}

export function PatternSettings({ p }: { p: Pattern }) {
  if (p.type === 'chords') return <ChordSettings p={p} />;
  if (p.type === 'beat') return <BeatSettings p={p} />;
  if (p.type === 'follow') return <FollowSettings p={p} />;
  const { clip, track } = currentClip.value!;
  return (
    <>
    <Field label="Make something up" hint="Replaces these notes. Undo brings them back.">
      {track.kind === 'drums' ? <button type="button" class="btn small" onClick={() => rewrite(clip.id, 'beat')}><Icon name="dice" size={16} />Beat</button>
        : (['melody', 'riff'] as const).map((k) => <button type="button" key={k} class="btn small" onClick={() => rewrite(clip.id, k)}><Icon name="dice" size={16} />{k === 'melody' ? 'Melody' : 'Riff'}</button>)}
    </Field>
    {track.kind === 'pitched' && <Field label="Move all notes">
      {([[-12, 'Octave down'], [-1, 'Half step down'], [1, 'Half step up'], [12, 'Octave up']] as const).map(([d, l]) => (
        <button type="button" key={d} class="btn small" title={l} aria-label={l} onClick={() => change((x) => x.notes.forEach((n: any) => { n.pitch = Math.max(0, Math.min(127, n.pitch + d)); }))}>{d > 0 ? `+${d}` : `−${-d}`}</button>
      ))}
    </Field>}
    </>
  );
}

/** Same style, played another way. */
function Variation({ seed }: { seed?: number }) {
  return (
    <Field label="Variation" hint={seed ? undefined : 'This is the style as written.'}>
      <button type="button" class="btn small" onClick={() => change((d) => { d.seed = newSeed(); })}><Icon name="dice" size={16} />Another one</button>
      {!!seed && <button type="button" class="btn small quiet" onClick={() => change((d) => { delete d.seed; })}>As written</button>}
    </Field>
  );
}
const other = (table: Record<string, string>, now: string) => pick(Object.keys(table).filter((x) => x !== now));

function ChordSettings({ p }: { p: Extract<Pattern, { type: 'chords' }> }) {
  const [bad, setBad] = useState<string[]>([]);
  const barFor = spansFrom(currentClip.value!.clip.at);
  const list: BarSpan[] = [];
  for (let i = 0; barFor(i).at < p.len; i++) list.push(barFor(i));
  const text = chordsToText(p.chords, list);
  const apply = (value: string) => {
    const r = textToChords(value, barFor);
    setBad(r.bad);
    if (r.bad.length || !r.chords.length) return;
    const end = barFor(r.bars - 1);
    const len = end.at + end.len;
    const { clip } = currentClip.value!;
    edit((s) => {
      const d = s.patterns[p.id] as typeof p;
      d.chords = r.chords;
      // A clip that showed the pattern exactly once keeps doing so, if there is room.
      for (const t of s.tracks) for (const c of t.clips) if (c.id === clip.id && c.dur === d.len && !t.clips.some((x) => x !== c && x.at < c.at + len && x.at >= c.at)) c.dur = len;
      d.len = len;
    });
  };
  const key = barAt(compiled.value.bars, currentClip.value!.clip.at).key;
  const presets = [{ group: 'Forms and vamps', items: FORMS.map((x) => [x.id, x.label] as [string, string]) }, { group: 'Colorful', items: (PROGRESSIONS as any[]).map((x, i) => [String(i), x.name] as [string, string]) }];
  return (
    <>
      <Field label="Chords" hint={<>One bar between each |. Leave a bar empty and the chords rest while the bass plays on. Use . to hold, % to repeat a bar, - to stop the bass too.</>}>
        <textarea key={text} rows={3} aria-label="Chords" spellcheck={false} onBlur={(e) => e.currentTarget.value.trim() !== text && apply(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } }}>{text}</textarea>
        {!!bad.length && <p class="bad" role="alert">Not a chord I know: {bad.join(', ')}. The pattern hasn’t changed.</p>}
        <button type="button" class="btn small" onClick={() => change((d) => { d.chords = madeChords(currentClip.value!.clip.at, p.len, p.chords.map((c) => c.sym).join(' ')); })}><Icon name="dice" size={16} />Make some up</button>
        <Select label="Load a progression" value="" options={[{ group: 'Replace these chords', items: [['', 'Load a progression…']] }, ...presets]} onChange={(v) => { const f = FORMS.find((x) => x.id === v); if (f) apply(progressionText(f, key)); else if (v) apply(realize((PROGRESSIONS as any[])[+v], key).join(' | ')); }} />
      </Field>
      <div class="row">
        {p.chords.filter((c) => chordOf(c.sym)).map((c, i) => (
          <button type="button" key={i} class="btn small" title="Play this chord and move there" onClick={() => { hear(c.sym, p.voicing); seekTick(currentClip.value!.clip.at + c.at); }}>{c.sym}</button>
        ))}
      </div>
      <Field label="Playing style"><Select label="Playing style" value={p.rhythm} options={rhythms} onChange={(v) => change((d) => { d.rhythm = v; })} /><Dice label="Another playing style" onClick={() => change((d) => { d.rhythm = other(COMP_RHYTHMS, p.rhythm); })} /></Field>
      <Variation seed={p.seed} />
      <Field label="Voicing"><Select label="Voicing" value={p.voicing} options={VOICINGS} onChange={(v) => change((d) => { d.voicing = v; })} /></Field>
    </>
  );
}

export function hear(sym: string, voicing: Voicing = 'piano') {
  const ch = chordOf(sym);
  if (!ch) return;
  const g = voicing === 'guitar' && guitarOptions(sym)[0];
  if (g) return preview('jazzGuitar', g.notes.map((n: any) => n.midi), 1.4, 0.03);
  const v = pianoVoicing(ch, null);
  preview('piano', [...v.lh, ...v.rh], 1.2);
}

function BeatSettings({ p }: { p: Extract<Pattern, { type: 'beat' }> }) {
  const styles = Object.entries(DRUM_STYLES);
  const own = p.meter;
  return (
    <>
      <Field label="Style"><Select label="Drum style" value={p.style} options={styles} onChange={(v) => change((d) => { d.style = v; })} /><Dice label="Another drum style" onClick={() => change((d) => { d.style = other(DRUM_STYLES, p.style); })} /></Field>
      <Variation seed={p.seed} />
      <Field label="How busy"><Seg label="How busy" value={String(p.busy ?? 1)} options={[['0', 'Plain'], ['1', 'Some variation'], ['2', 'Busy']]} onChange={(v) => change((d) => { d.busy = +v; })} /></Field>
      <Field label="Fills" hint="Each section also ends with one, unless fills are off."><Seg label="Fills" value={String(p.fills ?? 8)} options={[['0', 'Off'], ['2', '2 bars'], ['4', '4 bars'], ['8', '8 bars']]} onChange={(v) => change((d) => { d.fills = +v; })} /></Field>
      <Field label="Meter" hint={own ? 'This beat runs in its own meter and drifts against the song’s bars.' : undefined}>
        <Toggle on={!!own} onChange={(v) => change((d) => { d.meter = v ? meter(7, 8) : null; })}>Use its own meter</Toggle>
        {own && <MeterInput num={own.num} den={own.den} groups={own.groups} onChange={(m) => change((d) => { d.meter = m; d.len = barLen(m) * 2; })} />}
      </Field>
    </>
  );
}

function FollowSettings({ p }: { p: Extract<Pattern, { type: 'follow' }> }) {
  const s = song.value;
  const me = currentClip.value!.track.id;
  const pitched = s.tracks.filter((t) => t.id !== me && t.kind === 'pitched');
  const any = s.tracks.filter((t) => t.id !== me);
  const broken = compiled.value.broken.has(p.id);
  const bassStyles: [string, string][] = p.rhythmFrom ? [['roots', 'Roots'], ['root5', 'Root and fifth'], ['octaves', 'Octaves']] : Object.entries(BASS_STYLES);
  const arps: [string, string][] = [['arpUp', 'Up'], ['arpUpDown', 'Up and down'], ['arpMade', 'Made up']];
  const set = (patch: Partial<typeof p>) => change((d) => Object.assign(d, patch));
  const role = (r: typeof p.role) => set({ role: r, style: r === 'bass' ? 'root5' : r === 'arp' ? 'arpUp' : 'offbeat', ...(r === 'double' ? { octave: 1 } : { octave: 0 }) });
  return (
    <>
      {broken && <p class="bad" role="alert">{p.harmony && s.tracks.some((t) => t.id === p.harmony) ? 'This is following itself, so it stays silent. Pick another track.' : 'Pick a track to follow. Until then it stays silent.'}</p>}
      <Field label={p.role === 'double' ? 'Copy the notes of' : 'Follow the chords of'}>
        <Select label="Track to follow" value={p.harmony ?? ''} options={[...(pitched.some((t) => t.id === p.harmony) ? [] : [['', 'Pick a track…'] as [string, string]]), ...pitched.map((t) => [t.id, t.name] as [string, string])]} onChange={(v) => v && set({ harmony: v })} />
      </Field>
      <Field label="Play it as">
        <Seg label="Role" value={p.role} options={[['bass', 'Bass'], ['chords', 'Chords'], ['arp', 'Picked'], ['double', 'Double']]} onChange={role} />
      </Field>
      {p.role !== 'double' && (
        <Field label="Rhythm">
          <Select label="Rhythm" value={p.rhythmFrom ?? ''} onChange={(v) => set({ rhythmFrom: v || null, ...(v && p.role === 'bass' && !['roots', 'root5', 'octaves'].includes(p.style) ? { style: 'roots' } : {}), ...(!v && p.style === 'octaves' ? { style: 'roots' } : {}) })}
            options={[['', 'From a style'], ...any.map((t) => [t.id, t.kind === 'drums' ? (p.role === 'bass' ? `With the kick (${t.name})` : `With kick and snare (${t.name})`) : `Same as ${t.name}`] as [string, string])]} />
        </Field>
      )}
      {p.role === 'bass' && <Field label="Style"><Select label="Bass style" value={p.style} options={bassStyles} onChange={(v) => set({ style: v })} /><Dice label="Another bass style" onClick={() => set({ style: other(Object.fromEntries(bassStyles), p.style) })} /></Field>}
      {p.role === 'chords' && !p.rhythmFrom && <Field label="Playing style"><Select label="Playing style" value={p.style} options={strums} onChange={(v) => set({ style: v })} /><Dice label="Another playing style" onClick={() => set({ style: other(Object.fromEntries(strums), p.style) })} /></Field>}
      {p.role === 'arp' && !p.rhythmFrom && <Field label="Pattern"><Seg label="Arpeggio" value={p.style} options={arps} onChange={(v) => set({ style: v })} /></Field>}
      {(p.role === 'chords' || p.role === 'arp') && <Field label="Voicing"><Select label="Voicing" value={p.voicing} options={VOICINGS} onChange={(v) => set({ voicing: v as Voicing })} /></Field>}
      {p.role === 'chords' && !p.rhythmFrom && rangeOf(currentClip.value!.track.instrument).voices === 1 && <Toggle on={!!p.phrases} onChange={(v) => set({ phrases: v || undefined })}>Lead into the next chord</Toggle>}
      {p.role !== 'double' && !p.rhythmFrom && <Variation seed={p.seed} />}
      <Field label="Octave"><Stepper label="Octave" min={-3} max={3} value={p.octave} onChange={(v) => set({ octave: v })} format={(v) => (v > 0 ? `+${v}` : String(v))} /></Field>
      {pitched.some((t) => t.id === p.harmony) && <button type="button" class="btn small quiet" onClick={() => selectClip(s.tracks.find((t) => t.id === p.harmony)!.clips[0]?.id ?? null)}>Go to {s.tracks.find((t) => t.id === p.harmony)!.name}</button>}
    </>
  );
}

/** Any meter, with its grouping: 22/8 as 3+3+3+3+3+3+2+2. */
export function MeterInput({ num, den, groups, onChange }: { num: number; den: number; groups: number[]; onChange: (m: ReturnType<typeof meter>) => void }) {
  const [err, setErr] = useState('');
  const uneven = den > 4 || groups.some((g) => g !== 1);
  return (
    <div class="stack" style={{ gap: '8px' }}>
      <div class="row">
        <Stepper label="Beats per bar" min={1} max={32} value={num} onChange={(v) => { setErr(''); onChange(meter(Math.round(v), den)); }} />
        <span>/</span>
        <Select label="Beat unit" value={String(den)} options={[['2', '2'], ['4', '4'], ['8', '8'], ['16', '16']]} onChange={(v) => { setErr(''); onChange(meter(num, +v)); }} />
      </div>
      {uneven && (
        <label class="row hint">Grouping
          <TextInput key={groups.join('+')} label="Grouping" value={groups.join('+')} onCommit={(v) => {
            const g = v.split(/[^\d]+/).filter(Boolean).map(Number);
            const sum = g.reduce((a, b) => a + b, 0);
            if (sum !== num || g.some((x) => x < 1)) return setErr(`${v} adds up to ${sum}, but the bar has ${num} beats.`);
            setErr('');
            onChange(meter(num, den, g));
          }} />
        </label>
      )}
      {err && <p class="bad" role="alert">{err}</p>}
    </div>
  );
}
