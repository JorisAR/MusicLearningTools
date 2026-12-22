// The chords of a backing track: the order of its sections, and a card for each section.
import { useState } from 'preact/hooks';
import { Dice, Icon, IconButton, Select, TextInput } from '../ui/bits';
import { FORMS, arrange, feelOf, keyOf, keyUp, meterOf, moveText, newSection, nextId, readChords, redraw, type BackingPlan, type Section } from '../bands';
import { PROGRESSIONS, progressionText } from '../harmony';
import { TRACK_COLORS } from '../model';
import { pretty } from '@engine/lib/theory.js';

const MOVES: [number, string][] = [[1, 'Up a half step'], [2, 'Up a whole step'], [3, 'Up a minor third'], [4, 'Up a major third'], [5, 'Up a fourth'], [6, 'Up a tritone'], [7, 'Up a fifth'], [8, 'Down a major third'], [9, 'Down a minor third'], [10, 'Down a whole step'], [11, 'Down a half step']];
const colorOf = (id: string) => TRACK_COLORS[[2, 1, 4, 5, 3, 6, 0, 7][id.charCodeAt(0) - 65] ?? 7];
const MOST = 16;

/** `at`: which block is sounding, or -1. */
export function Arrangement({ plan, put, at, playFrom }: { plan: BackingPlan; put: (p: BackingPlan) => void; at: number; playFrom: (block: number) => void }) {
  const [picked, setPicked] = useState(-1);
  const sel = picked < plan.form.length ? picked : -1;
  const m = meterOf(plan);
  const { feel } = feelOf(plan);
  const of = (id: string) => plan.sections.find((s) => s.id === id);
  const nameOf = (id: string) => of(id)?.name ?? ({ A: 'A', B: plan.sections[0].name === 'Verse' ? 'Chorus' : 'B', C: 'Bridge' } as Record<string, string>)[id] ?? id;

  const edit = (id: string, patch: Partial<Section>) => put({ ...plan, sections: plan.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  /** After the chosen block, or at the end. */
  const add = (id: string, p = plan) => {
    const i = sel < 0 ? plan.form.length : sel + 1;
    put({ ...p, form: plan.form.slice(0, i) + id + plan.form.slice(i) });
    if (sel >= 0) setPicked(i);
  };
  const move = (by: number) => {
    const f = [...plan.form];
    [f[sel], f[sel + by]] = [f[sel + by], f[sel]];
    put({ ...plan, form: f.join('') });
    setPicked(sel + by);
  };
  const drop = () => { put({ ...plan, form: plan.form.slice(0, sel) + plan.form.slice(sel + 1) }); setPicked(-1); };
  const erase = (id: string) => {
    const sections = plan.sections.filter((s) => s.id !== id);
    put({ ...plan, sections, form: plan.form.replaceAll(id, '') || sections[0].id });
    setPicked(-1);
  };
  /** The first section sets the song's scale. The others keep the one they had. */
  const load = (s: Section, id: string) => {
    const x = PROGRESSIONS.find((q) => q.id === id);
    if (!x) return;
    const first = s.id === plan.sections[0].id;
    const key = keyOf(plan, { up: s.up, scale: x.scale }).key;
    const next = { ...s, chords: progressionText(x, key), scale: first || x.scale === plan.scale ? undefined : x.scale };
    put({ ...plan, scale: first ? x.scale : plan.scale, sections: plan.sections.map((o) => (o.id === s.id ? next : first && x.scale !== plan.scale ? { ...o, scale: o.scale ?? plan.scale } : o)) });
  };
  const shift = (s: Section, up: number) => edit(s.id, { up: up || undefined, chords: moveText(s.chords, up - (s.up ?? 0), keyOf(plan, { ...s, up })) });

  const fits = [...new Set(feel.chords)].map((id) => PROGRESSIONS.find((x) => x.id === id)!);
  const others = PROGRESSIONS.filter((x) => !fits.includes(x));
  const item = (x: (typeof PROGRESSIONS)[number]) => [x.id, x.label] as [string, string];

  const card = (s: Section) => {
    const { bad, section: bars, chords } = readChords(s.chords, m);
    const mine = PROGRESSIONS.find((x) => progressionText(x, keyOf(plan, s).key) === s.chords.trim());
    const used = plan.form.includes(s.id);
    return (
      <div class={`sec ${used ? '' : 'spare'}`} key={s.id} style={{ '--tc': colorOf(s.id) }}>
        <header>
          <TextInput label="Section name" value={s.name} onCommit={(name) => edit(s.id, { name: name.slice(0, 24) })} />
          <span class="hint">{used ? `${bars} bars` : 'Not used'}</span>
          <Dice label={`Other chords for ${s.name}`} onClick={() => put(redraw(plan, s.id))} />
          {plan.sections.length > 1 && <IconButton icon="trash" label={`Delete ${s.name}`} onClick={() => erase(s.id)} />}
        </header>
        <textarea aria-label={`Chords of ${s.name}`} rows={2} spellcheck={false} autocapitalize="off" value={s.chords} onInput={(e) => edit(s.id, { chords: e.currentTarget.value })} />
        {bad.length ? <p class="bad" role="alert">Not a chord: {bad.join(', ')}</p> : !chords.length && used && <p class="bad" role="alert">Write at least one chord.</p>}
        <div class="row">
          <Select label={`Progression of ${s.name}`} value={mine?.id ?? ''} options={[...(mine ? [] : [{ group: 'Now', items: [['', 'Made up, or your own']] as [string, string][] }]), { group: `Fits ${feel.label.toLowerCase()}`, items: fits.map(item) }, { group: 'More', items: others.map(item) }]} onChange={(id) => load(s, id)} />
          {(plan.sections.length > 1 || s.up) && <Select label={`Key of ${s.name}`} value={String(s.up ?? 0)} options={[['0', 'Song’s key'], ...MOVES.map(([up, label]) => [String(up), `${label}, ${pretty(keyUp(plan.key, up))}`] as [string, string])]} onChange={(v) => shift(s, +v)} />}
        </div>
      </div>
    );
  };

  const full = plan.form.length >= MOST;
  return (
    <>
      <div class="blocks" role="group" aria-label="Order of the sections">
        {[...plan.form].map((id, i) => (
          <button type="button" key={i} class={`${i === sel ? 'sel' : ''} ${i === at ? 'now' : ''}`} style={{ '--tc': colorOf(id) }} aria-pressed={i === sel} onClick={() => setPicked(i === sel ? -1 : i)}>{nameOf(id)}</button>
        ))}
      </div>
      <div class="row block-tools">
        {sel < 0 ? <p class="hint">Tap a block to move it, remove it or play from it.</p> : (
          <>
            <IconButton icon="play" label="Play from this block" onClick={() => playFrom(sel)} />
            <span class="flip"><IconButton icon="left" label="Move earlier" disabled={!sel} onClick={() => move(-1)} /></span>
            <span class="flip r"><IconButton icon="left" label="Move later" disabled={sel === plan.form.length - 1} onClick={() => move(1)} /></span>
            <IconButton icon="trash" label="Remove from the order" disabled={plan.form.length < 2} onClick={drop} />
          </>
        )}
      </div>
      <div class="row block-add">
        {plan.sections.map((s) => <button type="button" key={s.id} class="btn small" disabled={full} aria-label={`Add ${s.name} to the order`} onClick={() => add(s.id)}><Icon name="plus" size={14} />{s.name}</button>)}
        {nextId(plan) && <button type="button" class="btn small quiet" disabled={full} onClick={() => { const s = newSection(plan); add(s.id, { ...plan, sections: [...plan.sections, s] }); }}><Icon name="plus" size={14} />New section</button>}
        <Select label="Common orders" value={FORMS.includes(plan.form) ? plan.form : ''} options={[...(FORMS.includes(plan.form) ? [] : [['', 'Your own order'] as [string, string]]), ...FORMS.map((f) => [f, f.length > 1 ? [...f].map(nameOf).join(', ') : `${nameOf(f)}, over and over`] as [string, string])]} onChange={(f) => { if (f) { put(arrange(plan, f)); setPicked(-1); } }} />
      </div>
      <div class="secs">{plan.sections.map(card)}</div>
      <p class="hint">One bar between each |, like Dm7 G7 | Cmaj7. In an empty bar the chords rest.</p>
    </>
  );
}
