// One section of the song: its name, length, key, meter and tempo, and where it goes.
import { Field, Seg, Select, Sheet, Stepper, TextInput } from '../ui/bits';
import { MeterInput } from './pattern';
import { song, compiled, edit, endGesture, tick, seekTick, loop, selectClip, pref, say } from '../state';
import { reshape, setBars, setKey, setMeter, setTempo, copySlice, emptySlice, type Key, type Slice } from '../sections';
import { barAt, type Compiled } from '../compile';
import { KEYS, SCALE_GROUPS, SCALES, pretty } from '@engine/lib/theory.js';

const moveNotes = pref('keyMovesNotes', true);

/** The song's parts as the strip shows them. Bars before the first named section are a part too. */
export function partsOf(c: Compiled) {
  const first = c.sections[0];
  const head = !first || first.bar > 0 ? [{ name: '', bar: 0, tick: 0, end: first?.tick ?? c.length }] : [];
  return [...head, ...c.sections];
}
export const partAt = (c: Compiled, t: number) => Math.max(0, partsOf(c).findLastIndex((p) => p.tick <= t));

const nextName = (name: string) => {
  const taken = new Set(song.value.sections.map((x) => x.name));
  const base = name.replace(/ \d+$/, '') || 'Part';
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
};

export function KeyPicker({ value, onChange }: { value: Key; onChange: (k: Key) => void }) {
  return (
    <>
      <Select label="Key" value={value.key} options={[...new Set([...KEYS, value.key])].map((k: any) => [k, pretty(k)] as [string, string])} onChange={(key) => onChange({ ...value, key })} />
      <Select label="Scale" value={value.scale} options={SCALE_GROUPS.map((g: any) => ({ group: g.label, items: g.ids.map((i: string) => [i, SCALES[i].name]) }))} onChange={(scale) => onChange({ ...value, scale })} />
    </>
  );
}

export function SectionSheet({ index, onIndex, onClose }: { index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const c = compiled.value;
  const parts = partsOf(c);
  const i = Math.min(index, parts.length - 1);
  const p = parts[i];
  const last = barAt(c.bars, p.end - 1).index;
  const bar = c.bars[p.bar];
  const count = last - p.bar + 1;
  const bpm = Math.round((song.value.tempos.findLast((t) => t.at <= p.tick) ?? song.value.tempos[0]).bpm);
  const mixed = c.bars.slice(p.bar, last + 1).some((b) => JSON.stringify(b.meter) !== JSON.stringify(bar.meter));

  /** Rebuild the song around a change, keeping the playhead and loop on this section. */
  const change = (fn: (list: Slice[], s: Parameters<Parameters<typeof edit>[0]>[0]) => void, key = '', then = i) => {
    const looped = loop.value?.a === p.tick && loop.value.b === p.end;
    edit((s) => reshape(s, (list) => fn(list, s)), key && `${key}${i}`);
    selectClip(null);
    const now = partsOf(compiled.value)[then];
    loop.value = looped && now ? { a: now.tick, b: now.end } : null;
    if (now) seekTick(now.tick);
    if (then !== i) onIndex(then);
  };
  const inside = tick.value > p.tick + 1 && tick.value < p.end;
  const cut = barAt(c.bars, tick.value).index;

  return (
    <Sheet title={p.name || 'Whole song'} onClose={onClose}>
      <p class="hint">{count === 1 ? `Bar ${p.bar + 1}` : `Bars ${p.bar + 1} to ${last + 1}`}. Changes here only affect this section.</p>
      <Field label="Name"><TextInput key={`${i}${p.name}`} label="Section name" value={p.name || 'Untitled'} onCommit={(name) => change((l) => { l[i].name = name; })} /></Field>
      <Field label="Key" hint={moveNotes.value ? 'Notes and chords move to the new key. Tracks that follow others move along.' : 'The music stays as it is. Only the suggested scales and note names change.'}>
        <KeyPicker value={bar} onChange={(k) => change((l, s) => setKey(s, l[i], k, moveNotes.value))} />
        <Seg label="When the key changes" value={moveNotes.value ? 'y' : 'n'} options={[['y', 'Move the notes'], ['n', 'Only the scales']]} onChange={(v) => { moveNotes.value = v === 'y'; }} />
      </Field>
      <Field label="Meter" hint={mixed ? 'This section changes meter partway. Setting one here applies it to every bar.' : 'Beats, chords and followers adapt. Riffs you drew keep their own length.'}>
        <MeterInput num={bar.meter.num} den={bar.meter.den} groups={bar.meter.groups} onChange={(m) => change((l, s) => setMeter(s, l[i], m), 'secmeter')} />
      </Field>
      <Field label="Tempo"><Stepper label="Tempo" min={20} max={320} value={bpm} onChange={(v) => change((l) => setTempo(l[i], v), 'sectempo')} /></Field>
      <Field label="Length in bars" hint="Patterns that reach the end repeat to fill the new bars."><Stepper label="Length in bars" min={1} max={500} value={count} onChange={(v) => change((l) => setBars(l[i], Math.round(v)), 'secbars')} /></Field>
      <div class="row">
        <button type="button" class="btn small" onClick={() => { seekTick(p.tick); loop.value = { a: p.tick, b: p.end }; onClose(); }}>Loop it</button>
        <button type="button" class="btn small" onClick={() => change((l) => { l.splice(i + 1, 0, { ...copySlice(l[i]), name: nextName(p.name) }); }, '', i + 1)}>Duplicate</button>
        <button type="button" class="btn small" disabled={i === 0} onClick={() => change((l) => { l.splice(i - 1, 0, l.splice(i, 1)[0]); }, '', i - 1)}>Move earlier</button>
        <button type="button" class="btn small" disabled={i === parts.length - 1} onClick={() => change((l) => { l.splice(i + 1, 0, l.splice(i, 1)[0]); }, '', i + 1)}>Move later</button>
      </div>
      <div class="row">
        <button type="button" class="btn small quiet" onClick={() => {
          if (!inside || cut === p.bar) return say('Move the playhead to where the new section should start.');
          edit((s) => { s.sections = [...s.sections, { bar: cut, name: nextName(p.name) }].sort((a, b) => a.bar - b.bar); });
          onIndex(i + 1);
        }}>Split at playhead{inside && cut > p.bar ? ` (bar ${cut + 1})` : ''}</button>
        <button type="button" class="btn small quiet" onClick={() => change((l) => { l.splice(i + 1, 0, emptySlice(l[i], nextName('Section'))); }, '', i + 1)}>Add an empty one after</button>
        {i > 0 && <button type="button" class="btn small quiet" onClick={() => { edit((s) => { s.sections = s.sections.filter((x) => x.bar !== p.bar); }); onIndex(i - 1); }}>Join with the one before</button>}
        {parts.length > 1 && <button type="button" class="btn small quiet bad" onClick={() => { change((l) => { l.splice(i, 1); }, '', Math.max(0, i - 1)); say(`Deleted ${p.name || 'the section'}. Undo brings it back.`); }}>Delete with its music</button>}
      </div>
    </Sheet>
  );
}

/** Move the whole song to another key, sections included. */
export function transposeSong(by: number) {
  edit((s) => reshape(s, (list) => {
    for (const sl of list) {
      const from = KEYS.indexOf(sl.bars[0].key.key.replace('C#', 'Db').replace('G#', 'Ab'));
      const keys = sl.bars.map((b) => ({ ...b.key }));
      setKey(s, sl, { key: KEYS[(from + by + 12) % 12], scale: keys[0].scale }, true);
      sl.bars.forEach((b, k) => { b.key = { key: KEYS[(KEYS.indexOf(keys[k].key.replace('C#', 'Db').replace('G#', 'Ab')) + by + 12) % 12], scale: keys[k].scale }; });
    }
  }));
  endGesture();
}
